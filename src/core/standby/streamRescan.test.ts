import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  type PathLike,
  readFileSync,
  type WatchOptionsWithStringEncoding,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { STANDBY_HELLO_ORDER, type StandbyOrderChannel, type StandbyView } from "@shared/standby";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { DeviceOutOfReachError } from "../connection/connection";
import { openDatabase } from "../storage/db";
import { STANDBY_COPY, STANDBY_DIR, StandbyKeeper } from "./keeper";
import { StandbyStream, type StandbyStreamHost } from "./stream";

/**
 * INF-1374 (INF-1180 Q4): slow the standby stream's full folder walk from
 * 60 s to 15 min while macOS's file watch is healthy, keeping live watch
 * copies immediate, lost/failed watch rescans within 60 s, the 60 s retry
 * cap (MAX_RETRY_MS) separate, and Linux's 60 s cadence unchanged.
 */

const realSetTimeout = globalThis.setTimeout;

type WatchHandle = {
  dir: string;
  emitError: () => void;
};

const watching = vi.hoisted(() => ({
  /** When set, newly opened and existing wrapped watchers drop file events. */
  drop: false,
  /** When set, opening a watch whose path contains this substring throws EMFILE. */
  failMatch: null as string | null,
  /** Opened watchers for tests that trigger watch loss explicitly. */
  opened: [] as WatchHandle[],
}));

vi.mock("node:fs", async (load) => {
  const actual = await load<typeof import("node:fs")>();
  const watch = ((path: PathLike, ...rest: unknown[]) => {
    const dir = String(path);
    if (watching.failMatch && dir.includes(watching.failMatch)) {
      throw Object.assign(new Error(`EMFILE: too many open files, watch '${dir}'`), {
        code: "EMFILE",
      });
    }
    const listener = typeof rest[0] === "function" ? rest[0] : rest[1];
    const options = (
      typeof rest[0] === "function" ? {} : (rest[0] ?? {})
    ) as WatchOptionsWithStringEncoding;
    const wrapped = new EventEmitter() as EventEmitter & { close: () => void; unref: () => void };
    const inner = actual.watch(path, options, (event: string, name: string | null) => {
      if (watching.drop) return;
      if (typeof listener === "function") listener(event, name);
    });
    inner.on("error", (error) => wrapped.emit("error", error));
    wrapped.close = () => inner.close();
    wrapped.unref = () => inner.unref();
    watching.opened.push({
      dir,
      emitError: () => {
        inner.close();
        wrapped.emit("error", new Error("watch lost"));
      },
    });
    return wrapped as unknown as ReturnType<typeof actual.watch>;
  }) as typeof actual.watch;
  return { ...actual, watch };
});

type Home = {
  userData: string;
  db: ReturnType<typeof openDatabase>;
  knowledge: Database.Database;
};

type Computer = {
  id: string;
  workDir: string;
  keeper: StandbyKeeper;
  reach: boolean;
  failing?: boolean;
  onOrder?: (channel: string) => void;
};

const opened: { close: () => void }[] = [];

afterEach(() => {
  for (const each of opened.splice(0).reverse()) each.close();
  watching.drop = false;
  watching.failMatch = null;
  watching.opened = [];
  vi.useRealTimers();
});

function home(): Home {
  const userData = scratchDir("infinitary-standby-rescan-home-");
  const db = openDatabase(userData);
  mkdirSync(join(userData, "knowledge"), { recursive: true });
  const knowledge = new Database(join(userData, "knowledge", "knowledge.db"));
  knowledge.pragma("journal_mode = WAL");
  knowledge.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT)");
  mkdirSync(join(userData, "crewmates", "t1", "evidence"), { recursive: true });
  writeFileSync(join(userData, "crewmates", "t1", "transcript.jsonl"), '{"line":1}\n');
  mkdirSync(join(userData, "devices"), { recursive: true });
  writeFileSync(join(userData, "devices", "devices.json"), "[]\n");
  opened.push({ close: () => knowledge.close() }, { close: () => db.close() });
  return { userData, db, knowledge };
}

function computer(id: string): Computer {
  const workDir = scratchDir(`infinitary-standby-rescan-${id}-`);
  return {
    id,
    workDir,
    reach: true,
    keeper: new StandbyKeeper({ workDir, log: () => {} }),
  };
}

function copyOf(there: Computer): string {
  return join(there.workDir, STANDBY_DIR, STANDBY_COPY);
}

function stream(at: Home, computers: Computer[], overrides?: Partial<StandbyStreamHost>) {
  let views: StandbyView[] = [];
  const stagingDir = join(scratchDir("infinitary-standby-rescan-staging-"), "standby-stream");
  const s = new StandbyStream({
    userData: at.userData,
    claudeDir: null,
    stagingDir,
    pagesDatabases: () => [
      { path: "firstmate.db", connection: () => at.db },
      { path: "knowledge/knowledge.db", connection: () => at.knowledge },
    ],
    ask: async (deviceId, channel, args) => {
      const there = computers.find((each) => each.id === deviceId);
      if (!there?.reach) throw new DeviceOutOfReachError();
      there.onOrder?.(channel);
      if (there.failing) throw new Error("the computer could not answer");
      const order = JSON.parse(JSON.stringify(args));
      const answer = await there.keeper.answer(channel as StandbyOrderChannel, order);
      return JSON.parse(JSON.stringify(answer));
    },
    inReach: (deviceId) => computers.find((each) => each.id === deviceId)?.reach ?? false,
    speaksCopy: (deviceId) => computers.find((each) => each.id === deviceId)?.reach ?? false,
    speaksPacks: () => true,
    onReach: () => () => {},
    emit: (next) => {
      views = next;
    },
    log: () => {},
    watchApart: false,
    ...overrides,
  });
  opened.push({ close: () => s.dispose() });
  return {
    s,
    state: (deviceId: string) => views.find((view) => view.deviceId === deviceId),
  };
}

async function waitUntil(check: () => boolean, label: string, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise<void>((resolve) => realSetTimeout(resolve, 10));
  }
}

const MINUTE = 60_000;
const FIFTEEN_MINUTES = 15 * MINUTE;

describe("healthy macOS standby rescan cadence", () => {
  it("copies a file change at once while macOS's watch is healthy, without waiting for a rescan", async () => {
    const at = home();
    const one = computer("one");
    let rescans = 0;
    const { s, state } = stream(at, [one], {
      platform: "darwin",
      step: <T>(name: string, run: () => T): T => {
        if (name === "standby-rescan") rescans += 1;
        return run();
      },
    });
    s.start();
    s.name("one", true);
    await waitUntil(() => state("one")?.state === "in-sync", "initial sync");

    const added = join(at.userData, "crewmates", "t1", "evidence", "live.log");
    const copied = join(copyOf(one), "crewmates", "t1", "evidence", "live.log");
    writeFileSync(added, "live change\n");
    await waitUntil(
      () => existsSync(copied) && readFileSync(copied, "utf8") === "live change\n",
      "added file copied via healthy watch",
    );

    // Edit an existing file in place: the watch still copies it at once.
    const transcript = join(at.userData, "crewmates", "t1", "transcript.jsonl");
    const copiedTranscript = join(copyOf(one), "crewmates", "t1", "transcript.jsonl");
    writeFileSync(transcript, '{"line":1}\n{"line":2}\n');
    await waitUntil(
      () => readFileSync(copiedTranscript, "utf8") === '{"line":1}\n{"line":2}\n',
      "in-place edit copied via healthy watch",
    );
    expect(rescans).toBe(0);
  });

  it("waits 15 minutes after the last look ends while macOS's watch is healthy, never while one runs", async () => {
    const at = home();
    const one = computer("one");
    one.reach = false;
    let looks = 0;
    let endLook = () => {};
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { s } = stream(at, [one], {
      platform: "darwin",
      step: <T>(name: string, run: () => T): T => {
        if (name !== "standby-rescan") return run();
        looks += 1;
        return new Promise<void>((resolve) => {
          endLook = resolve;
        }) as T;
      },
    });
    s.start();
    s.name("one", true);

    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(looks).toBe(0);
    await vi.advanceTimersByTimeAsync(FIFTEEN_MINUTES - MINUTE - 1);
    expect(looks).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(looks).toBe(1);

    // A slow look holds the next one back until it finishes.
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(looks).toBe(1);
    endLook();
    await vi.advanceTimersByTimeAsync(FIFTEEN_MINUTES - 1);
    expect(looks).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(looks).toBe(2);
  });

  it("rescans immediately when macOS's watch is lost and picks up later missed changes within 60 seconds", async () => {
    const at = home();
    const one = computer("one");
    let periodicRescans = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { s, state } = stream(at, [one], {
      platform: "darwin",
      step: <T>(name: string, run: () => T): T => {
        if (name === "standby-rescan") periodicRescans += 1;
        return run();
      },
    });
    s.start();
    s.name("one", true);
    await waitUntil(() => state("one")?.state === "in-sync", "initial sync");

    // Still healthy at 60 s: no periodic rescan yet.
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(periodicRescans).toBe(0);

    // Drop watch events, write a file, and signal watch loss.
    watching.drop = true;
    const beforeLoss = join(at.userData, "crewmates", "t1", "evidence", "before-loss.txt");
    const copiedBeforeLoss = join(copyOf(one), "crewmates", "t1", "evidence", "before-loss.txt");
    writeFileSync(beforeLoss, "missed before loss\n");
    const crewWatcher = watching.opened.find((each) => each.dir.endsWith("crewmates"));
    expect(crewWatcher).toBeDefined();
    crewWatcher?.emitError();

    // Immediate rescan copies the file without waiting for any timer.
    await waitUntil(
      () =>
        existsSync(copiedBeforeLoss) &&
        readFileSync(copiedBeforeLoss, "utf8") === "missed before loss\n",
      "immediate rescan after watch loss",
    );

    // After watch loss, a later unwatched file must be found within 60 seconds.
    const afterLoss = join(at.userData, "crewmates", "t1", "evidence", "after-loss.txt");
    const copiedAfterLoss = join(copyOf(one), "crewmates", "t1", "evidence", "after-loss.txt");
    writeFileSync(afterLoss, "missed after loss\n");

    await vi.advanceTimersByTimeAsync(MINUTE - 1);
    expect(periodicRescans).toBe(0);
    expect(existsSync(copiedAfterLoss)).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(periodicRescans).toBe(1);
    await waitUntil(
      () =>
        existsSync(copiedAfterLoss) &&
        readFileSync(copiedAfterLoss, "utf8") === "missed after loss\n",
      "60-second fallback rescan after watch loss",
    );
  });

  it("falls back to 60-second rescans on macOS when opening a folder watch fails", async () => {
    const at = home();
    const one = computer("one");
    one.reach = false;
    watching.failMatch = "crewmates";
    let looks = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { s } = stream(at, [one], {
      platform: "darwin",
      step: <T>(name: string, run: () => T): T => {
        if (name === "standby-rescan") {
          looks += 1;
          return Promise.resolve() as T;
        }
        return run();
      },
    });
    s.start();
    s.name("one", true);

    await vi.advanceTimersByTimeAsync(MINUTE - 1);
    expect(looks).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(looks).toBe(1);
  });

  it("keeps the 60-second retry cap (MAX_RETRY_MS) separate from the 15-minute macOS rescan", async () => {
    const at = home();
    const one = computer("one");
    one.failing = true;
    const askTimes: number[] = [];
    one.onOrder = (channel) => {
      if (channel === STANDBY_HELLO_ORDER) askTimes.push(Date.now());
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const { s } = stream(at, [one], { platform: "darwin" });
    s.start();
    s.name("one", true);

    // 7 consecutive retry waits: 2 s, 4 s, 8 s, 16 s, 32 s, 60 s, 60 s (capped at MAX_RETRY_MS).
    const expectedWaits = [2_000, 4_000, 8_000, 16_000, 32_000, MINUTE, MINUTE];
    for (const wait of expectedWaits) {
      await vi.advanceTimersByTimeAsync(wait);
    }
    expect(askTimes.length).toBeGreaterThanOrEqual(expectedWaits.length + 1);
    const actualWaits = expectedWaits.map((_, i) => (askTimes[i + 1] ?? 0) - (askTimes[i] ?? 0));
    expect(actualWaits).toEqual(expectedWaits);
  });

  it("keeps Linux's 60-second rescan interval unchanged when the watch is healthy", async () => {
    const at = home();
    const one = computer("one");
    one.reach = false;
    let looks = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { s } = stream(at, [one], {
      platform: "linux",
      step: <T>(name: string, run: () => T): T => {
        if (name === "standby-rescan") {
          looks += 1;
          return Promise.resolve() as T;
        }
        return run();
      },
    });
    s.start();
    s.name("one", true);

    await vi.advanceTimersByTimeAsync(MINUTE - 1);
    expect(looks).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(looks).toBe(1);
  });
});
