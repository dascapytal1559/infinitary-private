import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { StandbyOrderChannel, StandbyView } from "@shared/standby";
import Database from "better-sqlite3";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openDatabase } from "../storage/db";
import { STANDBY_COPY, STANDBY_DIR, StandbyKeeper } from "./keeper";
import { StandbyStream } from "./stream";

/**
 * A database of the record other than those whose pages cross crosses whole,
 * from its own backup (docs/devices.md, "A full copy"). No watch here names
 * anything: each change reaches the copy through a look over the record,
 * whose findings the stream reads once, in the turn after.
 */
vi.mock("node:fs", async (load) => {
  const { EventEmitter } = await import("node:events");
  return {
    ...(await load<typeof import("node:fs")>()),
    watch: () => Object.assign(new EventEmitter(), { close: () => {}, unref: () => {} }),
  };
});

afterEach(() => vi.restoreAllMocks());

function homeWithCopy() {
  const userData = scratchDir("infinitary-other-databases-home-");
  const workDir = scratchDir("infinitary-other-databases-there-");
  const db = openDatabase(userData);
  onTestFinished(() => {
    db.close();
  });
  const keeper = new StandbyKeeper({ workDir, log: () => {} });
  let views: StandbyView[] = [];
  const stream = new StandbyStream({
    userData,
    claudeDir: null,
    stagingDir: join(scratchDir("infinitary-other-databases-staging-"), "standby-stream"),
    pagesDatabases: () => [{ path: "firstmate.db", connection: () => db }],
    // As over the connection: the order and its answer cross as JSON.
    ask: async (_deviceId, channel, args) =>
      JSON.parse(
        JSON.stringify(
          await keeper.answer(channel as StandbyOrderChannel, JSON.parse(JSON.stringify(args))),
        ),
      ),
    inReach: () => true,
    speaksCopy: () => true,
    speaksPacks: () => true,
    onReach: () => () => {},
    emit: (next) => {
      views = next;
    },
    log: () => {},
    watchApart: false,
  });
  onTestFinished(() => stream.dispose());
  const inSync = () =>
    vi.waitFor(() => expect(views[0]?.state).toBe("in-sync"), { timeout: 8_000 });
  const start = () => {
    stream.start();
    stream.name("mac-mini", true);
  };
  const inCopy = (path: string) => join(workDir, STANDBY_DIR, STANDBY_COPY, ...path.split("/"));
  return { userData, stream, start, inSync, inCopy };
}

/** The notes a database holds, or null while there is none to read. */
function notesIn(abs: string): string[] | null {
  try {
    const db = new Database(abs, { readonly: true, fileMustExist: true });
    try {
      return db.prepare("SELECT text FROM notes").pluck().all() as string[];
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

it("keeps the copy's database while the home cannot back it up, and sends it once it can", async () => {
  const { userData, stream, start, inSync, inCopy } = homeWithCopy();
  const path = "plugins/notes/store.db";
  const abs = join(userData, ...path.split("/"));
  mkdirSync(dirname(abs), { recursive: true });
  const store = new Database(abs);
  onTestFinished(() => {
    store.close();
  });
  store.exec("CREATE TABLE notes (text TEXT)");
  store.prepare("INSERT INTO notes VALUES (?)").run("first");
  // As SQLite answers a backup when the home's disk is full.
  const full = { on: true, refused: 0 };
  const backup = Database.prototype.backup;
  vi.spyOn(Database.prototype, "backup").mockImplementation(function (
    this: Database.Database,
    ...args: Parameters<Database.Database["backup"]>
  ) {
    if (!full.on || this.name !== abs) return backup.apply(this, args);
    full.refused += 1;
    return Promise.reject(
      Object.assign(new Error("database or disk is full"), { code: "SQLITE_FULL" }),
    );
  });

  // The first full copy waits for it, never goes without it.
  start();
  await vi.waitFor(() => expect(full.refused).toBeGreaterThan(0), { timeout: 8_000 });
  full.on = false;
  await inSync();
  expect(notesIn(inCopy(path))).toEqual(["first"]);

  full.on = true;
  full.refused = 0;
  store.prepare("INSERT INTO notes VALUES (?)").run("second");
  await stream.rescan();
  await vi.waitFor(() => expect(full.refused).toBeGreaterThan(0), { timeout: 8_000 });
  expect(notesIn(inCopy(path))).toEqual(["first"]);
  full.on = false;
  // The change is asked again, and read again for it.
  await vi.waitFor(() => expect(notesIn(inCopy(path))).toEqual(["first", "second"]), {
    timeout: 8_000,
  });
}, 30_000);

it.each([
  { what: "is no database", bytes: () => Buffer.from("id,name\n1,tea\n") },
  {
    what: "is a database cut short",
    bytes: () => {
      const whole = join(scratchDir("infinitary-other-databases-cut-"), "whole.db");
      const db = new Database(whole);
      db.exec("CREATE TABLE notes (text TEXT)");
      db.close();
      return readFileSync(whole).subarray(0, 100);
    },
  },
])(
  "carries a file named as a database that $what as its bytes, in its full copy and as it changes",
  async ({ bytes }) => {
    const { userData, stream, start, inSync, inCopy } = homeWithCopy();
    const path = "crewmates/t1/evidence/export.db";
    const abs = join(userData, ...path.split("/"));
    mkdirSync(dirname(abs), { recursive: true });
    const first = bytes();
    writeFileSync(abs, first);
    start();
    await inSync();
    expect(readFileSync(inCopy(path))).toEqual(first);

    const next = Buffer.concat([first, Buffer.from("2,coffee\n")]);
    writeFileSync(abs, next);
    await stream.rescan();
    await vi.waitFor(() => expect(readFileSync(inCopy(path))).toEqual(next), { timeout: 8_000 });
  },
  20_000,
);
