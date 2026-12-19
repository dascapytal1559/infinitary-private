import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import { runAntigravityMultiAccount } from "@shared/providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgyCommandScenario } from "../../../tests/helpers/agyCommandStandIn";
import type { AgyKeychain } from "../../../tests/helpers/agyKeychainStandIn";
import { codingSpec } from "../../../tests/helpers/codingSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type AccountBackend, statusFromHealth } from "../accounts/accountBackend";
import { appPathsFor } from "../paths";
import { AccountVault } from "../pi/accountVault";
import { PushedQuotaStore } from "../quota/pushedQuota";
import { AntigravityAuthBackend } from "./antigravityAuth";
import { ANTIGRAVITY_READ_HOME } from "./antigravityFolder";
import { AntigravityHome } from "./antigravityHome";
import { antigravityAvailableModels } from "./antigravityModels";
import { readUsageReport } from "./antigravityUsage";

/**
 * Intent: the captain's ask that Antigravity's sign-in survive agy's
 * keychain save race (infinitary-labs #1789): "serialize the app's own agy
 * runs and stop deleting agy's fallback sign-in copy", with no file-token
 * switch, no read, copy or move of the token, and one account on agy's own
 * sign-in. The app's reads, offer checks and crewmate sessions are its own;
 * agy is the scripted stand-in, whose sign-in lives in a stand-in keychain
 * that loses its item when two saves meet (`tests/helpers/agyKeychainStandIn.ts`).
 */

const HELPERS = join(import.meta.dirname, "../../../tests/helpers");
const ACCOUNT = "acct_agy";
const REPORT = readFileSync("tests/fixtures/antigravity/usage-report.json", "utf8");
/** Long enough that runs the app starts together save at the same moment. */
const SAVE_MS = 1_000;

beforeEach(() => runAntigravityMultiAccount(false));
afterEach(() => {
  vi.unstubAllEnvs();
  runAntigravityMultiAccount(true);
});

function accountVault() {
  const paths = appPathsFor(scratchDir("infinitary-vault-"));
  mkdirSync(paths.accountsDir, { recursive: true });
  writeFileSync(
    join(paths.accountsDir, "registry.json"),
    JSON.stringify({
      version: 1,
      accounts: [
        {
          id: ACCOUNT,
          providerId: ANTIGRAVITY_PROVIDER_ID,
          kind: "subscription_oauth",
          label: "Personal",
          enabled: true,
          createdAt: 3,
        },
      ],
      pins: {},
    }),
  );
  const backend: AccountBackend = {
    id: "antigravity",
    authTypes: () => ["oauth"],
    login: async () => {},
    logout: async () => ({ login: "kept" }),
    health: async () => ({ state: "healthy", authType: "oauth" }),
    renew: async () => ({ outcome: "unsupported" }),
    status: async () => statusFromHealth({ state: "healthy", authType: "oauth" }),
    binding: () => ({ via: "antigravity-login" }),
  };
  const vault = AccountVault.create(paths, {
    backends: [backend],
    modelsForAccount: () => antigravityAvailableModels(),
  });
  return { vault, accountsDir: paths.accountsDir };
}

/**
 * The stand-in program on a stand-in keychain that holds the sign-in, in a
 * scratch home that stands for the person's own, with no token file of agy's.
 */
function program() {
  const dir = scratchDir("infinitary-agy-keychain-");
  const person = join(dir, "person");
  mkdirSync(person);
  // agy's own home: with no token file there, agy keeps its sign-in in the keychain.
  vi.stubEnv("HOME", person);
  vi.stubEnv("USERPROFILE", person);
  const keychain: AgyKeychain = { item: join(dir, "keychain-item"), saveMs: SAVE_MS };
  writeFileSync(keychain.item, "stand-in token");
  const scenarioPath = join(dir, "scenario.json");
  const logPath = join(dir, "log.jsonl");
  writeFileSync(logPath, "");
  const acp = { keychain, turns: [] };
  const scenario: AgyCommandScenario = { keychain, acp, print: { stdout: REPORT, exit: 0 } };
  writeFileSync(scenarioPath, JSON.stringify(scenario));
  writeFileSync(`${scenarioPath}.crew.json`, JSON.stringify(acp));
  const command = (stand: string, scenarioFile: string) => () => ({
    command: process.execPath,
    args: [join(HELPERS, stand), scenarioFile, logPath],
  });
  return {
    person,
    keychain,
    cwd: dir,
    /** The program a sign-in, an offer check and a read start. */
    program: command("agyCommandStandIn.ts", scenarioPath),
    /** The program a crewmate's session starts. */
    launch: command("agyStandIn.ts", `${scenarioPath}.crew.json`),
    log: () =>
      readFileSync(logPath, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    /**
     * An agy run outside the app, such as one in a terminal, saving its
     * renewed token now: it holds the save until a run of the app meets it,
     * then writes the keychain item, before that run deletes it.
     */
    outsideSave() {
      const saving = `${keychain.item}.saving`;
      writeFileSync(saving, "");
      const met = setInterval(() => {
        if (!readFileSync(logPath, "utf8").includes('"exit":45')) return;
        clearInterval(met);
        writeFileSync(keychain.item, "stand-in token");
        rmSync(saving, { force: true });
      }, 20);
      met.unref();
    },
  };
}

/** A crewmate's session on the account, opened and closed once. */
async function crewmateRuns(
  home: AntigravityHome,
  agy: ReturnType<typeof program>,
  recordDir: string,
): Promise<void> {
  const factory = home.sessions("9.9.9-test", { refresh: async () => undefined });
  const session = await factory.open(
    codingSpec({
      binding: { backend: "antigravity", accountId: ACCOUNT },
      cwd: agy.cwd,
      recordDir,
    }),
  );
  session.dispose();
  await session.closed();
}

describe("Antigravity's keychain sign-in under agy's save race", () => {
  it("survives the idle read, the offer check, the Subscriptions read and a crewmate's start at one moment", async () => {
    const agy = program();
    const { vault, accountsDir } = accountVault();
    await vault.status(ACCOUNT);
    const readHome = join(accountsDir, ANTIGRAVITY_PROVIDER_ID, ACCOUNT, ANTIGRAVITY_READ_HOME);
    const home = new AntigravityHome({
      launch: agy.launch,
      program: agy.program,
      readUsage: () =>
        readUsageReport({
          readHome,
          env: { HOME: agy.person, PATH: process.env.PATH },
          launch: agy.program,
        }),
    });
    home.connect(
      vault,
      new PushedQuotaStore(),
      { latest: () => undefined, refresh: async () => undefined },
      (id, cutOff) => vault.noteCutOff(id, cutOff),
      { served: { refresh: async () => undefined }, accountsDir },
    );
    await home.settled();

    // The app's timer comes round, the person opens Subscriptions and a crewmate starts, together.
    home.idle();
    const offers = home.checkOffers({ staleOnly: true });
    await Promise.all([
      offers,
      home.opened(),
      crewmateRuns(home, agy, scratchDir("infinitary-crew-a-")),
    ]);

    // The idle read, the offer check, the Subscriptions read and the crewmate each renewed and saved.
    const saves = agy.log().filter((entry) => entry.keychain !== undefined);
    expect(saves).toEqual([
      { keychain: "saved" },
      { keychain: "saved" },
      { keychain: "saved" },
      { keychain: "saved" },
    ]);
    expect(existsSync(agy.keychain.item)).toBe(true);
    // The next crewmate finds the sign-in.
    await crewmateRuns(home, agy, scratchDir("infinitary-crew-b-"));
    expect(vault.cutOff(ACCOUNT)).toBeUndefined();
  }, 60_000);

  describe("a save from outside the app that a run of the app meets", () => {
    it("leaves agy's copy in a crewmate's folder, where the task's next session signs in", async () => {
      const agy = program();
      const home = new AntigravityHome({ launch: agy.launch, program: agy.program });
      const recordDir = scratchDir("infinitary-crew-");

      agy.outsideSave();
      await crewmateRuns(home, agy, recordDir);
      expect(agy.log()).toContainEqual(expect.objectContaining({ exit: 45 }));
      expect(existsSync(agy.keychain.item)).toBe(false);

      // The keychain item is gone; the copy agy wrote in the task's folder carries the next session.
      await crewmateRuns(home, agy, recordDir);
      // Its renewal saved the sign-in back to the keychain.
      expect(existsSync(agy.keychain.item)).toBe(true);
    }, 60_000);

    it("leaves agy's copy in the allowance read's home, where the next read signs in", async () => {
      const agy = program();
      const readHome = join(scratchDir("infinitary-agy-account-"), ANTIGRAVITY_READ_HOME);
      const read = () =>
        readUsageReport({
          readHome,
          env: { HOME: agy.person, PATH: process.env.PATH },
          launch: agy.program,
        });

      agy.outsideSave();
      expect(await read()).toMatchObject({ status: "ok" });
      expect(existsSync(agy.keychain.item)).toBe(false);

      expect(await read()).toMatchObject({ status: "ok" });
      expect(existsSync(agy.keychain.item)).toBe(true);
    }, 60_000);

    it("leaves agy's copy in the offer check's folder, where the next check signs in", async () => {
      const agy = program();
      const backend = new AntigravityAuthBackend({ program: agy.program });
      const account = {
        providerId: ANTIGRAVITY_PROVIDER_ID,
        accountId: ACCOUNT,
        dir: scratchDir("infinitary-agy-account-"),
      };

      agy.outsideSave();
      expect(await backend.checkOffers(account)).toMatchObject({ outcome: "opened" });
      expect(existsSync(agy.keychain.item)).toBe(false);

      expect(await backend.checkOffers(account)).toMatchObject({ outcome: "opened" });
      expect(existsSync(agy.keychain.item)).toBe(true);
    }, 60_000);
  });
});
