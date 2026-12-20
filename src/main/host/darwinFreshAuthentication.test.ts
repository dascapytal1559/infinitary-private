import { afterEach, describe, expect, it, vi } from "vitest";
import { createDarwinFreshAuthentication } from "./darwinFreshAuthentication";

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
});

type StandInMac = { biometryType: number; touchIdUsable: boolean };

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

describe("the home's Secrets confirmation on a Mac without Touch ID", () => {
  afterEach(() => {
    vi.doUnmock("koffi");
    vi.doUnmock("../../core/platform");
    vi.doUnmock("./darwinSecretCustody");
    vi.resetModules();
  });

  async function homeSecrets(mac: StandInMac) {
    const state = standInMac(mac);
    // The Keychain stays shut: composing the home's Secrets opens no item.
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
    const { NATIVE_SECRETS } = await import("./nativeSecrets");
    const secrets = NATIVE_SECRETS.darwin("Infinitary Secrets", {
      keychainFile: {
        status: async () => "unknown",
        unlock: async () => ({ kind: "failed", message: "not opened" }),
      },
      keychainPath: "/nowhere/login.keychain-db",
    });
    return { authentication: secrets?.authentication, state };
  }

  // Intent: INF-421 - on a headless Mac with no Touch ID sensor the login
  // password was the only factor, and a program holding it could approve its
  // own ask; there the home cannot confirm, so its asks go to an approving
  // phone or computer (docs/secrets.md, "On a computer that cannot confirm you").
  it("confirms nobody where the Mac has no sensor, and never shows the password prompt", async () => {
    const { authentication, state } = await homeSecrets({ biometryType: 0, touchIdUsable: false });
    expect(await authentication?.available()).toBe(false);
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(false);
    expect(state.policies).toEqual([1]);
  });

  // Intent: INF-421 - a Mac with a sensor keeps the password beside Touch ID,
  // even with its lid closed, where Touch ID itself cannot be used: a MacBook
  // Pro with its lid closed answered policy 1 no and biometryType 1.
  it("keeps Touch ID or the password where the Mac has a sensor, lid closed included", async () => {
    const { authentication, state } = await homeSecrets({ biometryType: 1, touchIdUsable: false });
    expect(await authentication?.available()).toBe(true);
    expect(await authentication?.confirm("Allow reading GITHUB_TOKEN for this task")).toBe(true);
    expect(state.policies).toEqual([2]);
  });
});

describe("Reset Infinitary's own confirmation on a Mac without Touch ID", () => {
  afterEach(() => {
    vi.doUnmock("koffi");
    vi.doUnmock("../../core/platform");
    vi.resetModules();
  });

  async function resetConfirmation(mac: StandInMac) {
    const state = standInMac(mac);
    const { freshAuthenticationFor } = await import("../reset/freshAuthentication");
    const authentication = freshAuthenticationFor(
      { kind: "flavor", flavor: "release", dir: "/nowhere/Infinitary" },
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
});
