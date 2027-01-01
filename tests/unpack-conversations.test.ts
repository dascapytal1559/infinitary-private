import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { unpackConversations } from "../scripts/unpack-conversations.ts";
import { listRecord } from "../src/core/homeMove/record";
import { FULL_FILE, REDO_FILE } from "../src/core/standby/keeper";
import { LONGEST_PACKABLE } from "../src/core/storage/packedSessions.ts";
import { markCompressed, marksCompressed } from "../src/core/storage/savedDataCompatibility.ts";
import { packSession } from "./helpers/packedSession";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * A version of the app that reads only plain conversations shows nothing of a
 * compressed one, so it opens the record only once every one is written back
 * and checked.
 */

// A setup file loads the lock module through the database before this file mocks node:fs:
// forgotten here, the command's imports read the mock.
vi.hoisted(() => vi.resetModules());

/** What runs as a folder is listed, and before a file or a link is opened or read whole. */
const listing = vi.hoisted(() => ({ of: (_folder: string) => {} }));
const reading = vi.hoisted(() => ({ of: (_call: string, _path: string) => {} }));
/** The most one read of an open file answers. */
const disk = vi.hoisted(() => ({ atOnce: Number.POSITIVE_INFINITY }));

vi.mock("node:fs", async (load) => {
  const actual = await load<typeof import("node:fs")>();
  const listed = actual.readdirSync as (...asked: unknown[]) => unknown;
  const readdirSync = (...asked: unknown[]) => {
    listing.of(String(asked[0]));
    return listed(...asked);
  };
  const told = <A extends unknown[], R>(call: string, run: (...asked: A) => R) =>
    ((...asked: A) => {
      reading.of(call, String(asked[0]));
      return run(...asked);
    }) as never;
  const readSync = (file: number, bytes: Buffer, at: number, length: number, from: number) =>
    actual.readSync(file, bytes, at, Math.min(length, disk.atOnce), from);
  return {
    ...actual,
    readdirSync,
    readSync,
    openSync: told("openSync", actual.openSync),
    readFileSync: told("readFileSync", actual.readFileSync),
    readlinkSync: told("readlinkSync", actual.readlinkSync),
  };
});

afterEach(() => {
  listing.of = () => {};
  reading.of = () => {};
  disk.atOnce = Number.POSITIVE_INFINITY;
});

const RECORDED = fileURLToPath(new URL("./fixtures/replay/sep14/crewmates", import.meta.url));

it("writes every task's compressed conversations back word for word, names one it cannot, and lets older versions in only after the last", () => {
  const userData = scratchDir("unpack-conversations-");
  const crewmates = join(userData, "crewmates");
  cpSync(RECORDED, crewmates, { recursive: true });
  const files = readdirSync(crewmates, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".jsonl"))
    .sort();
  expect(files.length).toBeGreaterThan(2);
  for (const name of files) packSession(join(crewmates, name));
  const damaged = join(crewmates, files[0] ?? "");
  const kept = readFileSync(`${damaged}.zst`);
  writeFileSync(`${damaged}.zst`, kept.subarray(0, 40));
  markCompressed(userData, true);

  expect(unpackConversations(userData)).toEqual({
    restored: files.length - 1,
    failed: [damaged],
  });
  expect(marksCompressed(userData)).toBe(true);
  writeFileSync(`${damaged}.zst`, kept);
  expect(unpackConversations(userData)).toEqual({ restored: 1, failed: [] });
  // Every build from before the compressed form opens exactly this marker.
  expect(JSON.parse(readFileSync(join(userData, "saved-data-format.json"), "utf8"))).toEqual({
    schemaVersion: 1,
    revision: 1,
  });

  const written = readdirSync(crewmates, { recursive: true, encoding: "utf8" });
  expect(written.filter((name) => name.includes(".jsonl")).sort()).toEqual(files);
  for (const name of files)
    expect(readFileSync(join(crewmates, name), "utf8")).toBe(
      readFileSync(join(RECORDED, name), "utf8"),
    );
});

/** A record with one recorded conversation, compressed. */
function oneCompressed() {
  const userData = join(scratchDir("unpack-one-"), "infinitary");
  const crewmates = join(userData, "crewmates");
  cpSync(RECORDED, crewmates, { recursive: true });
  const [name = ""] = readdirSync(crewmates, { recursive: true, encoding: "utf8" }).filter((each) =>
    each.endsWith(".jsonl"),
  );
  const file = join(crewmates, name);
  const words = readFileSync(file);
  return { userData, crewmates, file, words, packed: packSession(file) };
}

it("keeps every version of the app out until its last look over the conversations is done", () => {
  const { userData, crewmates } = oneCompressed();
  const looks: { marked: boolean; locked: boolean }[] = [];
  listing.of = (folder) => {
    if (folder === crewmates)
      looks.push({
        marked: marksCompressed(userData),
        locked: existsSync(`${userData}.move-lock`),
      });
  };
  expect(unpackConversations(userData)).toEqual({ restored: 1, failed: [] });
  expect(looks).toEqual([
    { marked: true, locked: true },
    { marked: true, locked: true },
  ]);
  expect(marksCompressed(userData)).toBe(false);
  expect(existsSync(`${userData}.move-lock`)).toBe(false);
});

// The app's pass could compress another conversation, or an older version write to one, as they are looked over.
it.each([
  [
    "the app is open",
    "SingletonLock",
    (lock: string) => symlinkSync(`${hostname()}-${process.pid}`, lock),
    "the app is open",
  ],
  [
    // As it reads once this computer's name has changed, or on a disk another computer uses too.
    "the app's lock names another computer",
    "SingletonLock",
    (lock: string) => symlinkSync(`another-computer-${process.pid}`, lock),
    "does not say whether the app is open",
  ],
  [
    "the app's lock cannot be read",
    "SingletonLock",
    (lock: string) => writeFileSync(lock, ""),
    "EINVAL",
  ],
  [
    "its background work runs",
    "work/running.lock",
    // The test runner that started this process: alive, and not this one.
    (lock: string) => writeFileSync(lock, `${process.ppid}\n`),
    "already works from this folder",
  ],
  [
    "its background work's lock cannot be read",
    "work/running.lock",
    (lock: string) => writeFileSync(lock, `${process.ppid}\n`, { mode: 0o000 }),
    "does not say what works from this folder",
  ],
  [
    // The moment between its making and its first bytes.
    "its background work's lock names no process yet",
    "work/running.lock",
    (lock: string) => writeFileSync(lock, ""),
    "does not say what works from this folder",
  ],
])("changes nothing while %s", (_, name, hold, refusal) => {
  const { userData, file, packed } = oneCompressed();
  mkdirSync(join(userData, "work"));
  const lock = join(userData, name);
  hold(lock);
  expect(() => unpackConversations(userData)).toThrow(refusal);
  expect(lstatSync(lock, { throwIfNoEntry: false })).toBeDefined();
  expect(readdirSync(dirname(file)).map((name) => join(dirname(file), name))).toContain(packed);
  expect(existsSync(file)).toBe(false);
  expect(marksCompressed(userData)).toBe(true);
  expect(existsSync(`${userData}.move-lock`)).toBe(false);
});

// A lock taken for one left behind would be removed, and its holder would write on beside the command.
it.each([
  ["the app", "SingletonLock", "readlinkSync", "the app is open"],
  ["its background work", "work/running.lock", "readFileSync", "already works from this folder"],
])(
  "changes nothing while %s runs, though only the first look at its lock succeeds",
  (_, name, call, refusal) => {
    const { userData, file } = oneCompressed();
    mkdirSync(join(userData, "work"));
    const lock = join(userData, name);
    if (name === "SingletonLock") symlinkSync(`${hostname()}-${process.pid}`, lock);
    else writeFileSync(lock, `${process.ppid}\n`);
    let looks = 0;
    reading.of = (asked, path) => {
      if (asked !== call || path !== lock || ++looks === 1) return;
      throw Object.assign(new Error(`EIO: i/o error, ${asked}`), { code: "EIO" });
    };
    expect(() => unpackConversations(userData)).toThrow(refusal);
    reading.of = () => {};
    expect(lstatSync(lock, { throwIfNoEntry: false })).toBeDefined();
    expect(existsSync(file)).toBe(false);
    expect(marksCompressed(userData)).toBe(true);
  },
);

it("changes nothing when background work makes its lock just before the command makes its own", () => {
  const { userData, file } = oneCompressed();
  mkdirSync(join(userData, "work"));
  const lock = join(userData, "work", "running.lock");
  reading.of = (asked, path) => {
    if (asked !== "openSync" || path !== lock) return;
    reading.of = () => {};
    // Made, and its process not yet written in it.
    writeFileSync(lock, "");
  };
  expect(() => unpackConversations(userData)).toThrow("does not say what works from this folder");
  expect(existsSync(lock)).toBe(true);
  expect(existsSync(file)).toBe(false);
  expect(marksCompressed(userData)).toBe(true);
});

it.each(["work", "crewmates"])(
  "changes nothing beyond a link that has the name of the record's %s folder",
  (name) => {
    const { userData, crewmates, file } = oneCompressed();
    const outside = join(scratchDir("unpack-outside-"), "theirs");
    if (name === "crewmates") renameSync(crewmates, outside);
    else mkdirSync(outside);
    chmodSync(outside, 0o755);
    symlinkSync(outside, join(userData, name));
    const there = readdirSync(outside, { recursive: true, encoding: "utf8" }).sort();
    expect(() => unpackConversations(userData)).toThrow("not a folder of this record's own");
    expect(readdirSync(outside, { recursive: true, encoding: "utf8" }).sort()).toEqual(there);
    expect(statSync(outside).mode & 0o777).toBe(0o755);
    expect(existsSync(file)).toBe(false);
    expect(marksCompressed(userData)).toBe(true);
  },
);

// The app finishes either at its next start, a full copy's by putting another copy in this one's place.
it.each([REDO_FILE, FULL_FILE])("restores no standby copy with %s left to finish", (name) => {
  const { userData, file } = oneCompressed();
  const standby = join(scratchDir("unpack-unfinished-"), "work", "standby");
  const copy = join(standby, "copy");
  cpSync(userData, copy, { recursive: true });
  writeFileSync(join(standby, name), "{}\n");
  expect(() => unpackConversations(copy)).toThrow("a change to finish");
  expect(existsSync(join(copy, relative(userData, file)))).toBe(false);
  expect(marksCompressed(copy)).toBe(true);
  rmSync(join(standby, name));
  expect(unpackConversations(copy)).toEqual({ restored: 1, failed: [] });
});

it("changes no standby copy while the background work that keeps it runs", () => {
  const { userData, file } = oneCompressed();
  const work = join(scratchDir("unpack-standby-"), "work");
  const copy = join(work, "standby", "copy");
  cpSync(userData, copy, { recursive: true });
  const lock = join(work, "running.lock");
  writeFileSync(lock, `${process.ppid}\n`);
  expect(() => unpackConversations(copy)).toThrow("already works from this folder");
  expect(marksCompressed(copy)).toBe(true);
  rmSync(lock);
  expect(unpackConversations(copy)).toEqual({ restored: 1, failed: [] });
  expect(existsSync(join(copy, relative(userData, file)))).toBe(true);
});

it.each([
  ["a folder", (file: string) => mkdirSync(join(file, "kept"), { recursive: true })],
  [
    "a link",
    (file: string, outside: string) => {
      writeFileSync(outside, "Rain by noon.\n");
      symlinkSync(outside, file);
    },
  ],
  ["a link to nothing", (file: string, outside: string) => symlinkSync(outside, file)],
])("names a conversation whose plain name %s has, and keeps older versions out", (_, take) => {
  const { userData, file, packed } = oneCompressed();
  const outside = join(scratchDir("unpack-outside-"), "notes.md");
  const bytes = readFileSync(packed);
  take(file, outside);
  const there = existsSync(outside);
  expect(unpackConversations(userData)).toEqual({ restored: 0, failed: [file] });
  expect(marksCompressed(userData)).toBe(true);
  expect(readFileSync(packed).equals(bytes)).toBe(true);
  expect(existsSync(outside)).toBe(there);
  if (there) expect(readFileSync(outside, "utf8")).toBe("Rain by noon.\n");
});

it("keeps the plain file a reopened task went on in, and leaves a record that can move at once", () => {
  const { userData, file, words } = oneCompressed();
  const more = Buffer.concat([words, Buffer.from("{}\n")]);
  writeFileSync(file, more);
  expect(unpackConversations(userData)).toEqual({ restored: 0, failed: [] });
  expect(marksCompressed(userData)).toBe(false);
  expect(readFileSync(file).equals(more)).toBe(true);
  const moves = listRecord(userData, null).map(({ path }) => path);
  const own = relative(userData, file).split(sep).join("/");
  expect(moves.filter((path) => path.startsWith(own))).toEqual([own]);
});

// No conversation is compressed past that length, but one reopened after a stop partway can grow past it.
it("keeps a plain file longer than any that is compressed without reading it whole", () => {
  const { userData, file, words, packed } = oneCompressed();
  writeFileSync(file, words);
  const size = LONGEST_PACKABLE + words.length;
  truncateSync(file, size);
  const readWhole: string[] = [];
  reading.of = (call, path) => {
    if (call === "readFileSync") readWhole.push(path);
  };
  expect(unpackConversations(userData)).toEqual({ restored: 0, failed: [] });
  expect(readWhole).toContain(packed);
  expect(readWhole).not.toContain(file);
  expect(statSync(file).size).toBe(size);
  expect(existsSync(packed)).toBe(false);
});

// A standby copy gets a compressed conversation before its older plain one goes, and may be left between the two.
it.each([
  ["whole", Number.POSITIVE_INFINITY],
  ["in pieces", 100],
])(
  "writes back the later words a compressed file has beside an older plain one read %s",
  (_, atOnce) => {
    const { userData, file, words } = oneCompressed();
    writeFileSync(file, words.subarray(0, 900));
    disk.atOnce = atOnce;
    expect(unpackConversations(userData)).toEqual({ restored: 1, failed: [] });
    expect(readFileSync(file).equals(words)).toBe(true);
    expect(readdirSync(dirname(file)).filter((name) => name.endsWith(".zst"))).toEqual([]);
    expect(marksCompressed(userData)).toBe(false);
  },
);

// Bytes that were never read are zeros, as is a file a crash left blank, and the one must not pass for the other.
it("keeps both forms of a conversation whose plain file ends as it is read, and keeps older versions out", () => {
  const { userData, file, words, packed } = oneCompressed();
  writeFileSync(file, Buffer.alloc(words.length));
  packSession(file);
  writeFileSync(file, words.subarray(0, 900));
  disk.atOnce = 0;
  expect(unpackConversations(userData)).toEqual({ restored: 0, failed: [file] });
  expect(readFileSync(file).equals(words.subarray(0, 900))).toBe(true);
  expect(existsSync(packed)).toBe(true);
  expect(marksCompressed(userData)).toBe(true);
});

it("keeps both forms of a conversation that each have words of their own, names it and keeps older versions out", () => {
  const { userData, file, words, packed } = oneCompressed();
  const bytes = readFileSync(packed);
  const other = Buffer.concat([words.subarray(0, 900), Buffer.from("{}\n")]);
  writeFileSync(file, other);
  expect(unpackConversations(userData)).toEqual({ restored: 0, failed: [file] });
  expect(readFileSync(file).equals(other)).toBe(true);
  expect(readFileSync(packed).equals(bytes)).toBe(true);
  expect(marksCompressed(userData)).toBe(true);
});

it("writes nothing back through a link in a task's folder or in place of one, and names each", () => {
  const userData = scratchDir("unpack-linked-");
  const crewmates = join(userData, "crewmates");
  const elsewhere = join(scratchDir("unpack-elsewhere-"), "task");
  cpSync(RECORDED, elsewhere, { recursive: true });
  const [task = ""] = readdirSync(elsewhere);
  const sessions = join(elsewhere, task, "sessions");
  for (const name of readdirSync(sessions)) packSession(join(sessions, name));
  const packed = readdirSync(sessions).sort();
  mkdirSync(join(crewmates, "own"), { recursive: true });
  symlinkSync(sessions, join(crewmates, "own", "sessions"));
  symlinkSync(join(elsewhere, task), join(crewmates, "whole"));

  const { restored, failed } = unpackConversations(userData);

  expect(restored).toBe(0);
  const named = (folder: string) =>
    packed.map((name) => join(crewmates, folder, "sessions", name.replace(/\.zst$/, "")));
  expect(failed.sort()).toEqual([...named("own"), ...named("whole")]);
  expect(readdirSync(sessions).sort()).toEqual(packed);
});

it("names a compressed file that is itself a link, and leaves the file it leads to as it is", () => {
  const userData = scratchDir("unpack-linked-file-");
  const elsewhere = scratchDir("unpack-elsewhere-");
  cpSync(RECORDED, elsewhere, { recursive: true });
  const [recorded = ""] = readdirSync(elsewhere, { recursive: true, encoding: "utf8" }).filter(
    (name) => name.endsWith(".jsonl"),
  );
  const target = packSession(join(elsewhere, recorded));
  const bytes = readFileSync(target);
  const sessions = join(userData, "crewmates", "own", "sessions");
  mkdirSync(sessions, { recursive: true });
  symlinkSync(target, join(sessions, "linked.jsonl.zst"));

  expect(unpackConversations(userData)).toEqual({
    restored: 0,
    failed: [join(sessions, "linked.jsonl")],
  });
  expect(readdirSync(sessions)).toEqual(["linked.jsonl.zst"]);
  expect(readFileSync(target).equals(bytes)).toBe(true);
});

it("never answers that all went well for a folder it cannot look in", () => {
  const userData = scratchDir("unpack-shut-");
  const crewmates = join(userData, "crewmates");
  // A data folder from before its first task has nothing to write back.
  expect(unpackConversations(userData)).toEqual({ restored: 0, failed: [] });
  cpSync(RECORDED, crewmates, { recursive: true });
  // The Finder leaves one in any folder it shows.
  writeFileSync(join(crewmates, ".DS_Store"), "");
  markCompressed(userData, true);
  const [first = ""] = readdirSync(crewmates).filter((name) => name !== ".DS_Store");
  const sessions = join(crewmates, first, "sessions");
  const shut = (folder: string, look: () => void) => {
    chmodSync(folder, 0o000);
    try {
      look();
    } finally {
      chmodSync(folder, 0o700);
    }
  };
  for (const folder of [userData, crewmates])
    shut(folder, () => expect(() => unpackConversations(userData)).toThrow("EACCES"));
  shut(sessions, () =>
    expect(unpackConversations(userData)).toEqual({ restored: 0, failed: [sessions] }),
  );
  expect(marksCompressed(userData)).toBe(true);
  expect(() => unpackConversations(join(userData, "mistyped"))).toThrow("ENOENT");
});
