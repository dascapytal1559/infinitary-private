import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import { runAntigravityMultiAccount } from "@shared/providers";
import { type QuotaSnapshotView, READING_STALE_AFTER_MS } from "@shared/quota";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgyCommandScenario } from "../../../tests/helpers/agyCommandStandIn";
import type { AgyScenario } from "../../../tests/helpers/agyStandIn";
import { codingSpec } from "../../../tests/helpers/codingSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type AccountBackend, statusFromHealth } from "../accounts/accountBackend";
import { startComputerAccounts } from "../helper/accounts";
import { appPathsFor } from "../paths";
import { AccountVault } from "../pi/accountVault";
import { PushedQuotaStore, pushedProviderViews } from "../quota/pushedQuota";
import { QuotaService } from "../quota/quotaService";
import { openInMemoryDatabase } from "../storage/db";
import { AntigravityHome } from "./antigravityHome";
import { antigravityAvailableModels } from "./antigravityModels";
import { type AntigravityAccount, readUsageReport } from "./antigravityUsage";

/**
 * Intent: the captain's "Anti-gravity wasn't refreshing its usage" and the
 * approved fix: with no Antigravity turn and nobody opening Settings, the
 * app's timer, start, wake and window focus read the active account before
 * its reading passes the 30-minute stale mark, about every 25 minutes. The
 * quota service, pushed readings and Antigravity wiring are the app's own;
 * the program is the scripted stand-in (`tests/helpers/agyCommandStandIn.ts`)
 * answering with the installed program's own usage report.
 */

const HELPERS = join(import.meta.dirname, "../../../tests/helpers");
const ACCOUNT = "acct_agy";
const MINUTE = 60_000;
const TICK = 5 * MINUTE;
/** Days before the reset the recorded report names. */
const MONDAY = Date.parse("2026-11-16T00:00:00Z");
const REPORT = readFileSync("tests/fixtures/antigravity/usage-report.json", "utf8");

beforeEach(() => {
  // The shipped build's path: one account on the program's own sign-in.
  runAntigravityMultiAccount(false);
  // The app's timers and clock only: the stand-in program runs on real ones.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(MONDAY);
});

afterEach(() => {
  vi.useRealTimers();
  runAntigravityMultiAccount(true);
});

function registry(dir: string) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "registry.json"),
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
}

/** The stand-in program and the reads it was asked for. */
function program() {
  const dir = scratchDir("infinitary-agy-idle-");
  const scenarioPath = join(dir, "scenario.json");
  const logPath = join(dir, "log.jsonl");
  const person = join(dir, "person");
  mkdirSync(person);
  writeFileSync(logPath, "");
  const play = (scenario: AgyCommandScenario) =>
    writeFileSync(scenarioPath, JSON.stringify(scenario));
  const answers = () => play({ print: { stdout: REPORT, exit: 0 } });
  answers();
  const inFlight: Promise<unknown>[] = [];
  let running = 0;
  let mostAtOnce = 0;
  const readUsage = (account?: AntigravityAccount) => {
    running += 1;
    mostAtOnce = Math.max(mostAtOnce, running);
    const read = readUsageReport({
      readHome: account?.readHome,
      env: { HOME: person, PATH: process.env.PATH },
      launch: () => ({
        command: process.execPath,
        args: [join(HELPERS, "agyCommandStandIn.ts"), scenarioPath, logPath],
      }),
    }).finally(() => {
      running -= 1;
    });
    inFlight.push(read);
    return read;
  };
  const turnOfTheLoop = () => new Promise((resolve) => setImmediate(resolve));
  return {
    dir,
    person,
    play,
    answers,
    readUsage,
    mostAtOnce: () => mostAtOnce,
    reads: () => inFlight.length,
    /** Waits for everything a reading moment set off. */
    async settled() {
      for (let pass = 0; pass < 3; pass += 1) {
        await turnOfTheLoop();
        await Promise.all(inFlight);
      }
      await turnOfTheLoop();
    },
  };
}

async function accountVault() {
  const paths = appPathsFor(scratchDir("infinitary-vault-"));
  registry(paths.accountsDir);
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
  await vault.status(ACCOUNT);
  return { vault, accountsDir: paths.accountsDir };
}

/** One computer's home, whose database outlives each start of the app. */
async function home() {
  const agy = program();
  const { vault, accountsDir } = await accountVault();
  const db = openInMemoryDatabase();
  const shown: QuotaSnapshotView[] = [];
  let stop = () => {};
  async function start(standIns: ConstructorParameters<typeof AntigravityHome>[0] = {}) {
    const pushed = new PushedQuotaStore(db);
    const antigravity = new AntigravityHome({
      ...standIns,
      program: () => undefined,
      readUsage: agy.readUsage,
    });
    const quota = new QuotaService({
      db,
      broadcast: (snapshot) => shown.push(snapshot),
      ownReading: () => antigravity.idle(),
      refresh: async () => ({
        snapshot: {
          generatedAt: new Date().toISOString(),
          fetchedAt: Date.now(),
          providers: pushedProviderViews(
            [
              {
                accountId: ACCOUNT,
                accountLabel: "Personal",
                quotaId: "antigravity",
                providerLabel: "Antigravity",
              },
            ],
            (id) => pushed.windowsFor(id),
            Date.now(),
          ),
        },
        catalog: { generatedAt: new Date().toISOString(), models: [] },
      }),
    });
    antigravity.connect(vault, pushed, quota, (id, cutOff) => vault.noteCutOff(id, cutOff), {
      served: { refresh: async () => undefined },
      accountsDir,
    });
    await antigravity.settled();
    quota.start();
    stop = () => quota.stop();
    await agy.settled();
    return { antigravity, quota };
  }
  return {
    agy,
    vault,
    start,
    stop: () => stop(),
    row: () => shown.at(-1)?.providers[0],
    /** Lets the app's own timer come round, one tick at a time. */
    async pass(ticks: number, each: () => void = () => {}) {
      for (let tick = 0; tick < ticks; tick += 1) {
        vi.advanceTimersByTime(TICK);
        await agy.settled();
        each();
      }
    },
  };
}

const minutesIn = () => (Date.now() - MONDAY) / MINUTE;

describe("an idle Antigravity account's reading", () => {
  it("never turns stale over four hours, at one read every 25 minutes", async () => {
    const world = await home();
    await world.start();
    const readAt = [minutesIn()];

    await world.pass(48, () => {
      if (world.agy.reads() > readAt.length) readAt.push(minutesIn());
      const row = world.row();
      expect(row?.stale).toBe(false);
      expect(Date.now() - (row?.measuredAt ?? 0)).toBeLessThanOrEqual(READING_STALE_AFTER_MS);
    });
    world.stop();

    expect(readAt).toEqual([0, 25, 50, 75, 100, 125, 150, 175, 200, 225]);
    expect(world.row()?.windows.map((window) => window.id)).toEqual([
      "model:claude+gpt:7d",
      "model:gemini:7d",
    ]);
  });

  it("is dated by the saved reading after a restart, neither forgotten nor read early", async () => {
    const world = await home();
    await world.start();
    await world.pass(2);
    world.stop();

    await world.start();
    expect(world.agy.reads()).toBe(1);
    await world.pass(2);
    expect(world.agy.reads()).toBe(1);
    await world.pass(1);
    expect(world.agy.reads()).toBe(2);
    world.stop();
  });

  it("is read at once on a wake or a window focus that finds it old, and not while it is fresh", async () => {
    const world = await home();
    const { quota } = await world.start();

    vi.setSystemTime(MONDAY + 10 * MINUTE);
    quota.onResumed();
    quota.onWindowFocus();
    await world.agy.settled();
    expect(world.agy.reads()).toBe(1);

    // Asleep for three hours: the timer fired for none of it.
    vi.setSystemTime(MONDAY + 180 * MINUTE);
    quota.onResumed();
    await world.agy.settled();
    expect(world.agy.reads()).toBe(2);
    expect(world.row()).toMatchObject({ stale: false, measuredAt: Date.now() });

    vi.setSystemTime(MONDAY + 240 * MINUTE);
    quota.onWindowFocus();
    await world.agy.settled();
    expect(world.agy.reads()).toBe(3);
    world.stop();
  });

  it("is left alone while the account is signed out", async () => {
    const world = await home();
    world.vault.noteCutOff(ACCOUNT, { class: "signed_out" });
    await world.start();
    await world.pass(12);
    world.stop();

    expect(world.agy.reads()).toBe(0);
  });

  it("is left alone while the account is paused, and read again once it resumes", async () => {
    const world = await home();
    world.vault.setEnabled(ACCOUNT, false);
    await world.start();
    await world.pass(12);
    expect(world.agy.reads()).toBe(0);

    world.vault.setEnabled(ACCOUNT, true);
    await world.pass(1);
    expect(world.agy.reads()).toBe(1);
    world.stop();
  });

  it("waits for a later tick after a failed read, and keeps the old reading meanwhile", async () => {
    const world = await home();
    const { quota } = await world.start();
    await world.pass(4);
    world.agy.play({ print: { exit: 1 } });
    await world.pass(1);
    expect(world.agy.reads()).toBe(2);
    expect(world.row()?.measuredAt).toBe(MONDAY);

    // A window focus two minutes later is no later tick.
    vi.setSystemTime(Date.now() + 2 * MINUTE);
    quota.onWindowFocus();
    await world.agy.settled();
    expect(world.agy.reads()).toBe(2);

    world.agy.answers();
    await world.pass(1);
    expect(world.agy.reads()).toBe(3);
    expect(world.row()).toMatchObject({ stale: false, measuredAt: Date.now() });
    world.stop();
  });

  it("adds no read of its own while a press is reading", async () => {
    const world = await home();
    const { antigravity, quota } = await world.start();

    vi.setSystemTime(MONDAY + 60 * MINUTE);
    const pressed = antigravity.press();
    quota.onResumed();
    await pressed;
    await world.agy.settled();
    world.stop();

    expect(world.agy.reads()).toBe(2);
  });

  it("runs one read at a time beside a running turn, and adds none of its own", async () => {
    const world = await home();
    const scenarioPath = join(world.agy.dir, "acp-scenario.json");
    const scenario: AgyScenario = { turns: [[{ wait: "cancel" }]] };
    writeFileSync(scenarioPath, JSON.stringify(scenario));
    const { antigravity, quota } = await world.start({
      launch: () => ({
        command: process.execPath,
        args: [join(HELPERS, "agyStandIn.ts"), scenarioPath, join(world.agy.dir, "acp.jsonl")],
      }),
      home: world.agy.person,
    });
    const cwd = join(world.agy.dir, "project");
    mkdirSync(cwd);
    const session = await antigravity
      .sessions("9.9.9-test", { refresh: async () => undefined })
      .open(
        codingSpec({
          binding: { backend: "antigravity", accountId: ACCOUNT },
          cwd,
          recordDir: join(world.agy.dir, "record"),
        }),
      );
    vi.setSystemTime(MONDAY + 60 * MINUTE);
    const turn = session.prompt("Tidy the notes.");
    try {
      // The turn's own read is under way as the machine reports a wake.
      quota.onResumed();
      await world.agy.settled();
      expect(world.agy.reads()).toBe(2);

      await world.pass(6);
      expect(world.agy.reads()).toBe(8);
      expect(world.agy.mostAtOnce()).toBe(1);
    } finally {
      await session.abort();
      await turn;
      session.dispose();
      await session.closed();
      world.stop();
    }
  });
});

describe("an idle Antigravity account on a computer that runs work", () => {
  it("is read at its start and by its own timer, and each reading is sent to the home", async () => {
    const agy = program();
    const dataDir = scratchDir("infinitary-agy-helper-idle-");
    registry(join(dataDir, "accounts"));
    const sent: (number | undefined)[] = [];
    const accounts = await startComputerAccounts({
      dataDir,
      // No program for the offer check this start runs, so it never finds the installed one.
      antigravity: { program: () => undefined, readUsage: agy.readUsage },
      onAllowance: (snapshot) =>
        sent.push(
          snapshot.providers.find((row) => row.accountId === ACCOUNT && row.windows.length > 0)
            ?.measuredAt,
        ),
    });
    try {
      // The start's reading moment follows the store's own first reads.
      await vi.waitUntil(() => agy.reads() === 1, { interval: 10 });
      await agy.settled();
      expect(sent.at(-1)).toBe(Date.now());

      for (let tick = 0; tick < 5; tick += 1) {
        const before = sent.length;
        vi.advanceTimersByTime(TICK);
        await vi.waitUntil(() => sent.length > before, { interval: 10 });
        await agy.settled();
      }
      expect(agy.reads()).toBe(2);
      expect(sent.at(-1)).toBe(Date.now());
    } finally {
      accounts.close();
    }
  });
});
