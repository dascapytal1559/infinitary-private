import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PasswordChoice } from "../../core/secrets/approvals";
import { STANDBY_LOCK_REASON } from "../../core/standby/lock";
import { createDarwinFreshAuthentication } from "./darwinFreshAuthentication";
import { PASSWORD_CHOICE_FILE } from "./passwordChoice";

// Intent: INF-1105 - fresh system authentication for a human Allow: the macOS
// binding reaches LocalAuthentication, and a confirmation the system could not
// ask the person for approves nothing (docs/secrets.md, "Trusted approvals").
// No prompt appears: interaction is refused, so the system answers at once.
describe.skipIf(process.platform !== "darwin")("macOS fresh authentication", () => {
  it("answers whether this Mac can confirm its owner, and approves nothing it could not ask", async () => {
    const silent = createDarwinFreshAuthentication({ interactionNotAllowed: true });
    expect(silent).toBeDefined();
    expect(typeof (await silent?.available())).toBe("boolean");
    expect(await silent?.confirm("Check the Secrets binding")).toBe(false);
    // A second confirmation gets a new context of its own and answers the same.
    expect(await silent?.confirm("Check the Secrets binding again")).toBe(false);
  });
});

/**
 * A stand-in for koffi's view of the Objective-C runtime, so no system prompt
 * appears and nothing reaches LocalAuthentication: a context can be refused
 * once, and each evaluation answers through the registered reply block, as
 * LocalAuthentication does when the person confirms, yes only for a policy
 * this Mac can evaluate.
 */
function fakeObjectiveC() {
  const state = {
    refuseNextContext: false,
    evaluated: [] as string[],
    /** The policies each evaluation asked: 1 is Touch ID alone, 2 adds a watch or the password. */
    policies: [] as number[],
    /** LABiometryType: 0 for a Mac with no Touch ID sensor, 1 for Touch ID. */
    biometryType: 1,
    /** Whether Touch ID can be used now; a closed MacBook lid refuses it. */
    touchIdUsable: true,
  };
  let reply: ((block: unknown, ok: number, error: unknown) => void) | undefined;
  const func = (name: string, result: string, args: unknown[]) => {
    if (name === "objc_getClass") return (cls: string) => ({ cls });
    if (name === "sel_registerName") return (selector: string) => selector;
    const can = (policy: number) =>
      policy === 1 && !(state.touchIdUsable && state.biometryType !== 0) ? 0 : 1;
    if (result === "uint8")
      return (_made: unknown, _selector: string, policy: number) => can(policy);
    if (result === "long") return () => state.biometryType;
    if (result === "void" && args.length === 5)
      return (_made: unknown, _selector: string, policy: number, text: { reason: string }) => {
        state.evaluated.push(text.reason);
        state.policies.push(policy);
        queueMicrotask(() => reply?.(null, can(policy), null));
      };
    if (result === "void") return () => undefined;
    if (args.length === 3)
      return (_object: unknown, _selector: string, reason: string) => ({ reason });
    return (object: { cls?: string }, selector: string) => {
      if (selector === "alloc" && object?.cls === "LAContext" && state.refuseNextContext) {
        state.refuseNextContext = false;
        return null;
      }
      if (selector === "alloc") return { of: object?.cls };
      if (selector === "init") return object;
      return undefined;
    };
  };
  const koffi = {
    load: () => ({ func, symbol: (name: string) => ({ symbol: name }) }),
    proto: (signature: string) => ({ signature }),
    struct: (name: string) => ({ name }),
    pointer: (type: unknown) => ({ pointer: type }),
    out: (type: unknown) => ({ out: type }),
    register: (callback: typeof reply) => {
      reply = callback;
      return { registered: true };
    },
    alloc: () => ({}),
    encode: () => undefined,
    sizeof: () => 32,
  };
  return { koffi, state };
}

describe("macOS fresh authentication after a failed confirmation", () => {
  afterEach(() => {
    vi.doUnmock("koffi");
    vi.doUnmock("../../core/platform");
    vi.resetModules();
  });

  // INF-3307 audit: one confirmation that failed before reaching the person
  // left the binding's queue rejected, so every later confirmation answered
  // no without asking until the app restarted.
  it("asks the person again for the next confirmation after one fails", async () => {
    const { koffi, state } = fakeObjectiveC();
    vi.resetModules();
    vi.doMock("koffi", () => ({ default: koffi }));
    vi.doMock("../../core/platform", () => ({ hostPlatform: () => "darwin" }));
    const { createDarwinFreshAuthentication: create } = await import("./darwinFreshAuthentication");
    const authentication = create();
    expect(authentication).toBeDefined();

    state.refuseNextContext = true;
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(false);
    expect(state.evaluated).toEqual([]);

    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(true);
    expect(state.evaluated).toEqual(["Allow reading GITHUB_TOKEN for this task"]);
  });

  // Intent: INF-16010's plan, part words-outside: Touch ID's reason carries no email, network address or key while
  // the window hides them, and the real words once it shows them (docs/private-details.md, "Words the system draws").
  it("asks with stand-ins for the details the window hides", async () => {
    const { koffi, state } = fakeObjectiveC();
    vi.resetModules();
    vi.doMock("koffi", () => ({ default: koffi }));
    vi.doMock("../../core/platform", () => ({ hostPlatform: () => "darwin" }));
    const { createDarwinFreshAuthentication: create } = await import("./darwinFreshAuthentication");
    const { followWindowHiding } = await import("./outsideWords");
    const authentication = create();
    const reason = "copy the deploy key for sam.lee@northwind.example on 192.168.1.24";

    expect(await authentication?.confirm(reason)).toBe(true);
    followWindowHiding(() => false);
    expect(await authentication?.confirm(reason)).toBe(true);
    expect(state.evaluated).toEqual([
      "copy the deploy key for [hidden email address] on [hidden network address]",
      reason,
    ]);
  });
});

type StandInMac = { biometryType: number; touchIdUsable: boolean };

const appFolders: string[] = [];
afterEach(() => {
  for (const dir of appFolders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * An app data folder holding the person's answer to Never accept this Mac's
 * password, as Settings saves it, or none before they answer.
 */
function appFolder(choice?: PasswordChoice): string {
  const dir = mkdtempSync(join(tmpdir(), "inf-password-choice-"));
  appFolders.push(dir);
  if (choice) writeFileSync(join(dir, PASSWORD_CHOICE_FILE), `{"choice":"${choice}"}\n`);
  return dir;
}

/** Mocks koffi with this Mac's LocalAuthentication; the next import composes on it. */
function standInMac(mac: StandInMac) {
  const { koffi, state } = fakeObjectiveC();
  Object.assign(state, mac);
  vi.resetModules();
  vi.doMock("koffi", () => ({ default: koffi }));
  vi.doMock("../../core/platform", async (original) => ({
    ...(await original<object>()),
    hostPlatform: () => "darwin",
  }));
  return state;
}

/** Mocks the Keychain shut: composing custody opens no item, and any read or write throws. */
function shutKeychain() {
  const shut = () => {
    throw new Error("no test opens the Keychain");
  };
  vi.doMock("./darwinSecretCustody", async (original) => ({
    ...(await original<object>()),
    loadDarwinCustodyApi: () => ({
      setUserInteractionAllowed: shut,
      read: shut,
      readOffThread: shut,
      write: shut,
      remove: shut,
    }),
  }));
}

describe("the home's Secrets confirmation on a Mac without Touch ID", () => {
  afterEach(() => {
    vi.doUnmock("koffi");
    vi.doUnmock("../../core/platform");
    vi.doUnmock("./darwinSecretCustody");
    vi.resetModules();
  });

  async function homeSecrets(mac: StandInMac, dataDir = "/nowhere/Infinitary") {
    const state = standInMac(mac);
    shutKeychain();
    const { NATIVE_SECRETS } = await import("./nativeSecrets");
    const secrets = NATIVE_SECRETS.darwin("Infinitary Secrets", {
      keychainFile: {
        status: async () => "unknown",
        unlock: async () => ({ kind: "failed", message: "not opened" }),
      },
      keychainPath: "/nowhere/login.keychain-db",
      dataDir,
    });
    return { authentication: secrets?.authentication, state };
  }

  // Intent: INF-421 - on a headless Mac with no Touch ID sensor the login
  // password was the only factor, and a program holding it could approve its
  // own ask; there the home cannot confirm, so its asks go to an approving
  // phone or computer (docs/secrets.md, "On a computer that cannot confirm you").
  // INF-435: it also says the sensor is why, so Settings names a Touch ID
  // keyboard or an approving device as the way out.
  it("confirms nobody where the Mac has no sensor, and never shows the password prompt", async () => {
    const { authentication, state } = await homeSecrets({ biometryType: 0, touchIdUsable: false });
    expect(await authentication?.available()).toBe(false);
    expect(await authentication?.lacksSensor?.()).toBe(true);
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(false);
    expect(state.policies).toEqual([1]);
  });

  // Intent: INF-421 - a Mac with a sensor keeps the password beside Touch ID,
  // even with its lid closed, where Touch ID itself cannot be used: a MacBook
  // Pro with its lid closed answered policy 1 no and biometryType 1.
  it("keeps Touch ID or the password where the Mac has a sensor, lid closed included", async () => {
    const { authentication, state } = await homeSecrets({ biometryType: 1, touchIdUsable: false });
    expect(await authentication?.available()).toBe(true);
    expect(await authentication?.lacksSensor?.()).toBe(false);
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(true);
    expect(state.policies).toEqual([2]);
  });

  // Intent: INF-605 - Kun's design pass on this rule: "Replace the sensor test
  // with a per-computer choice in Settings → Secrets, 'Never accept this
  // computer's password'", and the captain's call that a Mac without a sensor,
  // such as the headless Mac mini, keeps never accepting its password.
  it("reads the switch as on where a Mac with no sensor has no answer, and off where one with a sensor has none", async () => {
    const without = await homeSecrets({ biometryType: 0, touchIdUsable: false }, appFolder());
    expect(without.authentication?.passwordSwitch?.on()).toBe(true);
    const sensor = await homeSecrets({ biometryType: 1, touchIdUsable: true }, appFolder());
    expect(sensor.authentication?.passwordSwitch?.on()).toBe(false);
  });

  // Intent: INF-605 - with the switch off, a Mac with no sensor accepts its
  // password again: the person chose to, so it confirms with the password prompt.
  it("asks Touch ID or the password on a Mac with no sensor whose switch is off", async () => {
    const { authentication, state } = await homeSecrets(
      { biometryType: 0, touchIdUsable: false },
      appFolder("accept"),
    );
    expect(authentication?.passwordSwitch?.on()).toBe(false);
    expect(await authentication?.available()).toBe(true);
    expect(await authentication?.lacksSensor?.()).toBe(false);
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(true);
    expect(state.policies).toEqual([2]);
  });

  // Intent: INF-605 - with the switch on, a Mac with a sensor asks Touch ID
  // alone, so its password, which a program can hold, approves nothing.
  it("asks Touch ID alone on a Mac with a sensor whose switch is on", async () => {
    const { authentication, state } = await homeSecrets(
      { biometryType: 1, touchIdUsable: true },
      appFolder("never"),
    );
    expect(authentication?.passwordSwitch?.on()).toBe(true);
    expect(await authentication?.lacksSensor?.()).toBe(false);
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(true);
    expect(state.policies).toEqual([1]);
  });

  // Intent: INF-605 - the answer stays with this Mac's app folder and counts
  // at the next confirmation, with no restart.
  it("saves a turned switch in the app folder, and the next confirmation follows it", async () => {
    const dir = appFolder();
    const { authentication, state } = await homeSecrets(
      { biometryType: 1, touchIdUsable: true },
      dir,
    );
    expect(await authentication?.passwordSwitch?.set(true)).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, PASSWORD_CHOICE_FILE), "utf8"))).toEqual({
      choice: "never",
    });
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(true);
    expect(await authentication?.passwordSwitch?.set(false)).toBe(true);
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(true);
    expect(state.policies).toEqual([1, 2]);
  });
});

describe("Reset Infinitary's own confirmation on a Mac without Touch ID", () => {
  afterEach(() => {
    vi.doUnmock("koffi");
    vi.doUnmock("../../core/platform");
    vi.resetModules();
  });

  async function resetConfirmation(mac: StandInMac, dir = "/nowhere/Infinitary") {
    const state = standInMac(mac);
    const { freshAuthenticationFor } = await import("../reset/freshAuthentication");
    const authentication = freshAuthenticationFor(
      { kind: "flavor", flavor: "release", dir },
      "darwin",
    );
    return { authentication, state };
  }

  // Intent: INF-421 - the reset command and the screens shown when Infinitary
  // cannot open wipe Secrets too, and on a Mac with no sensor the login
  // password alone confirmed them; there the reset asks Touch ID alone, as
  // Secrets do, so the command, which a program can run, refuses
  // (docs/reset.md, "The row").
  it("confirms nobody where the Mac has no sensor, and never shows the password prompt", async () => {
    const { authentication, state } = await resetConfirmation({
      biometryType: 0,
      touchIdUsable: false,
    });
    expect(await authentication?.available()).toBe(false);
    expect(await authentication?.confirm("reset Infinitary")).toBe(false);
    expect(state.policies).toEqual([1]);
  });

  // Intent: INF-421 - a Mac with a sensor keeps Touch ID or its password for
  // the reset, lid closed included, as its Secrets do.
  it("keeps Touch ID or the password where the Mac has a sensor, lid closed included", async () => {
    const { authentication, state } = await resetConfirmation({
      biometryType: 1,
      touchIdUsable: false,
    });
    expect(await authentication?.available()).toBe(true);
    expect(await authentication?.confirm("reset Infinitary")).toBe(true);
    expect(state.policies).toEqual([2]);
  });

  // Intent: INF-605 - the reset follows the app folder's Never accept this
  // Mac's password, as Secrets do: turned on, a Mac with a sensor asks Touch ID alone.
  it("asks Touch ID alone where the app folder's switch is on", async () => {
    const { authentication, state } = await resetConfirmation(
      { biometryType: 1, touchIdUsable: true },
      appFolder("never"),
    );
    expect(await authentication?.confirm("reset Infinitary")).toBe(true);
    expect(state.policies).toEqual([1]);
  });
});

describe("approving for another computer on a Mac without Touch ID", () => {
  afterEach(() => {
    vi.doUnmock("koffi");
    vi.doUnmock("../../core/platform");
    vi.doUnmock("./darwinSecretCustody");
    vi.resetModules();
  });

  async function approver(mac: StandInMac, dir = "/nowhere/Infinitary") {
    const state = standInMac(mac);
    shutKeychain();
    const { nativeApprover } = await import("./nativeSecrets");
    const { softwareSigner } = await import("../view/macApprover");
    const host = nativeApprover({
      platform: "darwin",
      choice: { kind: "flavor", flavor: "release", dir },
    });
    return {
      authentication: host && "authentication" in host ? host.authentication : undefined,
      signer:
        host && "authentication" in host
          ? softwareSigner(host.custody, host.authentication)
          : undefined,
      state,
    };
  }

  // Intent: INF-449 - "A Mac with no Touch ID sensor keeps no approval key and
  // tells the home it needs Touch ID"; a MacBook with its lid closed needs
  // nothing, and a Magic Keyboard with Touch ID paired later counts at once.
  it("needs Touch ID only while the Mac has no sensor, lid closed included", async () => {
    const { signer, state } = await approver({ biometryType: 0, touchIdUsable: false });
    expect(await signer?.needs?.()).toBe("touch-id");
    state.biometryType = 1;
    expect(await signer?.needs?.()).toBeUndefined();
  });

  // Intent: INF-421 - a Mac's window signs Allows for another computer's asks,
  // and on a Mac with no sensor the login password alone signed them; there it
  // asks Touch ID alone, as its own Secrets do (docs/secrets.md, "Remote
  // decisions").
  it("confirms nobody where the Mac has no sensor, and never shows the password prompt", async () => {
    const { authentication, state } = await approver({ biometryType: 0, touchIdUsable: false });
    expect(await authentication?.available()).toBe(false);
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(false);
    expect(state.policies).toEqual([1]);
  });

  // Intent: INF-421 - a Mac with a sensor keeps Touch ID or its password for
  // its Allows, lid closed included, as its Secrets do.
  it("keeps Touch ID or the password where the Mac has a sensor, lid closed included", async () => {
    const { authentication, state } = await approver({ biometryType: 1, touchIdUsable: false });
    expect(await authentication?.available()).toBe(true);
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(true);
    expect(state.policies).toEqual([2]);
  });

  // Intent: INF-605 - an approving Mac follows its own app folder's Never
  // accept this Mac's password: turned off on a Mac with no sensor, it keeps a
  // key and signs with the password prompt.
  it("needs nothing and asks Touch ID or the password where the switch is off on a Mac with no sensor", async () => {
    const { authentication, signer, state } = await approver(
      { biometryType: 0, touchIdUsable: false },
      appFolder("accept"),
    );
    expect(await signer?.needs?.()).toBeUndefined();
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(true);
    expect(state.policies).toEqual([2]);
  });
});

describe("a copy's lock on a Mac without Touch ID", () => {
  afterEach(() => {
    vi.doUnmock("koffi");
    vi.doUnmock("../../core/platform");
    vi.doUnmock("./darwinSecretCustody");
    vi.resetModules();
  });

  /** The home's Keep Secrets there, as this Mac's lock keeper answers it. */
  async function keepSecretsHere(mac: StandInMac, dataDir = "/nowhere/Infinitary") {
    const state = standInMac(mac);
    shutKeychain();
    const { nativeStandbyLock } = await import("./nativeSecrets");
    const { StandbyLockKeeper } = await import("../../core/standby/lock");
    const keeper = new StandbyLockKeeper(
      nativeStandbyLock({
        platform: "darwin",
        flavor: "release",
        dataDir,
        screen: async () => true,
      }),
      () => undefined,
    );
    const answer = await keeper.answer([
      { request: "6f1d2c1e-6a49-4b4e-9b0a-0d1f7c3a2e55", ask: true },
    ]);
    return { answer, state };
  }

  // Intent: INF-421 - a copy's lock opens every secret kept with the copy, and
  // on a Mac with no sensor the login password alone made it; there the Mac
  // keeps no lock and asks nobody (docs/devices.md, "Secrets on a computer that
  // keeps a copy").
  it("keeps no lock where the Mac has no sensor, and never shows the password prompt", async () => {
    const { answer, state } = await keepSecretsHere({ biometryType: 0, touchIdUsable: false });
    expect(answer.state).toBe("unavailable");
    expect(state.policies).toEqual([]);
  });

  // Intent: INF-421 - a Mac with a sensor still asks Touch ID or its password
  // before it makes its lock, lid closed included.
  it("asks Touch ID or the password where the Mac has a sensor, lid closed included", async () => {
    const { answer, state } = await keepSecretsHere({ biometryType: 1, touchIdUsable: false });
    expect(answer.state).toBe("asking");
    await vi.waitFor(() => expect(state.evaluated).toEqual([STANDBY_LOCK_REASON]));
    expect(state.policies).toEqual([2]);
  });

  // Intent: INF-605 - a copy's lock follows the app folder's Never accept
  // this Mac's password: turned on, a Mac with a sensor asks Touch ID alone.
  it("asks Touch ID alone where the app folder's switch is on", async () => {
    const { answer, state } = await keepSecretsHere(
      { biometryType: 1, touchIdUsable: true },
      appFolder("never"),
    );
    expect(answer.state).toBe("asking");
    await vi.waitFor(() => expect(state.evaluated).toEqual([STANDBY_LOCK_REASON]));
    expect(state.policies).toEqual([1]);
  });
});
