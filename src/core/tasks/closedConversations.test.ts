import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import type { WorkerOptions } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";
import { packSession } from "../../../tests/helpers/packedSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { openInMemoryDatabase } from "../storage/db";
import { beginUnpacking, unpackSessionsAhead } from "../storage/packedSessions";
import {
  markCompressed,
  marksCompressed,
  recordPersistedFormat,
} from "../storage/savedDataCompatibility";
import { jsonlFilesIn } from "../storage/sessionReader";
import {
  ClosedConversations,
  type ClosedConversationsOptions,
  startClosedConversations,
} from "./closedConversations";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";

/**
 * INF-1547: a day after a task closes, its
 * conversations are compressed without losing a byte; a reopened task goes on
 * as before; the work goes a little at a time and stops when the disk or
 * processors are busy. A day runs from a file's last change, which only the
 * disk sets, so the clock here is this computer's with the days added.
 */

const DAY = 24 * 60 * 60 * 1000;
const RECORDED = join(
  import.meta.dirname,
  "../../../tests/fixtures/replay/handoff-approval/crewmates/8c300001/sessions/8c300001-235a-429d-a3ec-f812f73b4e00.jsonl",
);
const words = readFileSync(RECORDED);
const NAME = "8c300001-235a-429d-a3ec-f812f73b4e00.jsonl";

/** Processors with this share of their time idle since the last look. */
function idleAt(share: () => number) {
  const times = { idle: 0, all: 0 };
  return () => {
    times.idle += share() * 100;
    times.all += 100;
    return { ...times };
  };
}

/**
 * Stands between a conversation's part file and its new name, each once: the
 * compressing thread's answer that it wrote one, and a read ahead's step after
 * it wrote one. `read` comes before that, as the packed file is read. `program` runs in that thread before the pass's own.
 */
const boundary = vi.hoisted(() => ({
  threads: 0,
  program: "",
  packed: undefined as (() => void) | undefined,
  unpacked: undefined as (() => Promise<void>) | undefined,
  read: undefined as (() => void) | undefined,
}));

vi.mock("node:worker_threads", async (load) => {
  const actual = await load<typeof import("node:worker_threads")>();
  class Worker extends actual.Worker {
    constructor(program: string, options: WorkerOptions) {
      super(`${boundary.program}\n${program}`, options);
      boundary.threads += 1;
    }
    override emit(event: string | symbol, ...told: unknown[]): boolean {
      if (event === "message") {
        const packed = boundary.packed;
        boundary.packed = undefined;
        packed?.();
      }
      return Reflect.apply(super.emit, this, [event, ...told]);
    }
  }
  return { ...actual, Worker };
});

vi.mock("node:fs/promises", async (load) => {
  const actual = await load<typeof import("node:fs/promises")>();
  const utimes: typeof actual.utimes = async (...dates) => {
    const unpacked = boundary.unpacked;
    boundary.unpacked = undefined;
    await unpacked?.();
    return actual.utimes(...dates);
  };
  const readFile = async (...asked: Parameters<typeof actual.readFile>) => {
    const bytes = await actual.readFile(...asked);
    const read = boundary.read;
    boundary.read = undefined;
    read?.();
    return bytes;
  };
  return { ...actual, utimes, readFile };
});

afterEach(() => {
  Object.assign(boundary, {
    threads: 0,
    program: "",
    packed: undefined,
    unpacked: undefined,
    read: undefined,
  });
});

const partsIn = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".part"));

/** A record whose older builds are kept out already, as from its second pass on. */
function setup(options: Partial<ClosedConversationsOptions> = {}) {
  const paths = appPathsFor(join(scratchDir("closed-conversations-"), "infinitary"));
  mkdirSync(paths.userData);
  markCompressed(paths.userData, true);
  let days = 0;
  const now = () => Date.now() + days * DAY;
  const tasks = new TaskService({ db: openInMemoryDatabase(), now, strict: true });
  const rests: number[] = [];
  const conversations = new ClosedConversations({
    paths,
    tasks,
    held: () => false,
    holdsOutsideWords: async () => false,
    now,
    processors: idleAt(() => 0.6),
    rest: async (ms) => {
      rests.push(ms);
    },
    ...options,
  });
  return {
    paths,
    tasks,
    rests,
    conversations,
    pass: (count: number) => {
      days += count;
    },
    /** A task holding one recorded conversation, closed now unless named open. */
    task: (id: string, status: "cancelled" | "idle" = "cancelled") => {
      seedTask(tasks, { id, title: "Plan the forecast summary", status });
      const dir = crewmateSessionsDir(paths, id);
      mkdirSync(dir, { recursive: true });
      copyFileSync(RECORDED, join(dir, NAME));
      return { dir, file: join(dir, NAME) };
    },
  };
}

describe("a closed task's conversations", () => {
  it("are compressed once it has been closed for a day, and open again word for word", async () => {
    const { conversations, pass, task } = setup();
    const { dir, file } = task("forecast");
    utimesSync(file, 1_744_016_500, 1_744_016_500);

    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(readdirSync(dir)).toEqual([NAME]);

    pass(1.01);
    const done = await conversations.sweep();
    expect(readdirSync(dir)).toEqual([`${NAME}.zst`]);
    const packed = statSync(`${file}.zst`);
    expect(done).toEqual({
      files: 1,
      plainBytes: words.length,
      packedBytes: packed.size,
      failed: 0,
    });
    expect(packed.size).toBeLessThan(words.length / 2);
    expect(packed.mtimeMs).toBe(1_744_016_500_000);

    expect(jsonlFilesIn(dir)).toEqual([file]);
    expect(readFileSync(file).equals(words)).toBe(true);
  });

  // An older app shows none of a task's compressed words, so it is kept out before the first is compressed.
  it("are compressed only from the pass after the one that keeps older builds out, of a copy to go back to as well", async () => {
    const { conversations, pass, task, paths } = setup();
    const { userData } = paths;
    markCompressed(userData, false);
    // As an update leaves them: one copy with the marker of its day, and one from before the first marker.
    const kept = [
      join(userData, "before-source-run"),
      `${userData}.before-go-live-20261230T231200Z/record`,
    ];
    for (const copy of kept) mkdirSync(copy, { recursive: true });
    recordPersistedFormat(kept[0] as string);
    const records = [userData, ...kept];
    const { dir } = task("forecast");

    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(records.map(marksCompressed)).toEqual([false, false, false]);

    pass(1.01);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(records.map(marksCompressed)).toEqual([true, true, true]);
    expect(readdirSync(dir)).toEqual([NAME]);

    expect(await conversations.sweep()).toMatchObject({ files: 1, failed: 0 });
    expect(readdirSync(dir)).toEqual([`${NAME}.zst`]);
  });

  it("keep older builds out of no copy but the ones an update made", async () => {
    const { conversations, pass, task, paths } = setup();
    const { userData } = paths;
    markCompressed(userData, false);
    const others = [
      join(dirname(userData), "another-record"),
      `${userData}.before-go-live-notes/record`,
      `${userData}-dev.before-go-live-20261230T231200Z/record`,
    ];
    for (const other of others) mkdirSync(other, { recursive: true });
    const [linked = ""] = others;
    symlinkSync(linked, join(userData, "before-source-run"));
    mkdirSync(join(linked, "record"));
    symlinkSync(linked, `${userData}.before-go-live-20261230T231200Z`);
    task("forecast");
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(marksCompressed(userData)).toBe(true);
    for (const other of [...others, join(linked, "record")])
      expect(readdirSync(other)).not.toContain("saved-data-format.json");
  });

  it("stay plain while a copy to go back to cannot keep older builds out, tried once an hour however many are due", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { conversations, pass, task, paths } = setup();
    markCompressed(paths.userData, false);
    const kept = join(paths.userData, "before-source-run");
    mkdirSync(kept, { mode: 0o500 });
    const places = [task("a-first"), task("b-second")];
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 1 });
    expect(marksCompressed(paths.userData)).toBe(false);
    chmodSync(kept, 0o700);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    for (const { dir } of places) expect(readdirSync(dir)).toEqual([NAME]);
    expect(await conversations.sweep()).toMatchObject({ files: 2, failed: 0 });
    warned.mockRestore();
  });

  // No copy or move of the record takes a compressed conversation until it says that it has one.
  it("keep older builds out again when the record's marker was lost", async () => {
    const { conversations, pass, task, paths } = setup();
    packSession(task("forecast").file);
    markCompressed(paths.userData, false);
    pass(2);
    await conversations.sweep();
    expect(marksCompressed(paths.userData)).toBe(true);
  });

  it("stay plain once older builds are let in, a file compressed whole at that moment included", async () => {
    const { conversations, pass, task, paths } = setup();
    const { dir } = task("forecast");
    pass(2);
    boundary.packed = () => markCompressed(paths.userData, false);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(readdirSync(dir)).toEqual([NAME]);
  });

  it("stay plain for a day after a reader opened them again", async () => {
    const { conversations, pass, task } = setup();
    // Closed five days ago, its file written back now under the date it was last written.
    pass(-5);
    const { dir, file } = task("forecast");
    utimesSync(file, 1_744_016_500, 1_744_016_500);
    pass(5);
    expect(await conversations.sweep()).toMatchObject({ files: 0 });
    expect(readdirSync(dir)).toEqual([NAME]);
    pass(1.01);
    expect(await conversations.sweep()).toMatchObject({ files: 1 });
  });

  it("stay plain while the task is open or its conversation is", async () => {
    const held = new Set(["open-here"]);
    const { conversations, pass, task } = setup({ held: (id) => held.has(id) });
    const places = [task("working", "idle"), task("open-here")];
    pass(3);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    for (const { dir } of places) expect(readdirSync(dir)).toEqual([NAME]);
  });

  // Each happens once the thread has read the file and written its part file, before the pass lets the file go.
  it.each([
    ["grew", Buffer.concat([words, Buffer.from("{}\n")])],
    ["was written again at the same length", Buffer.from(words).fill("another", 900, 907)],
  ])("keep a file that %s while it was being compressed", async (_, now) => {
    const { conversations, pass, task } = setup();
    const { dir, file } = task("forecast");
    pass(2);
    let parts = 0;
    boundary.packed = () => {
      parts = partsIn(dir).length;
      writeFileSync(file, now);
    };
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(parts).toBe(1);
    expect(readdirSync(dir)).toEqual([NAME]);
    expect(readFileSync(file).equals(now)).toBe(true);
  });

  it("keep a file the pass cannot read, and go on with the next", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { conversations, pass, task } = setup();
    const unread = task("a-unread");
    const next = task("b-next");
    chmodSync(unread.file, 0o000);
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 1, failed: 1 });
    expect(readdirSync(unread.dir)).toEqual([NAME]);
    expect(readdirSync(next.dir)).toEqual([`${NAME}.zst`]);
    expect(warned).toHaveBeenCalledOnce();
    warned.mockRestore();
  });

  // A standby copy gets a compressed conversation before its older plain one goes, and may take over between the two.
  it("keep the words that only the compressed one of two forms has", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { conversations, pass, task } = setup();
    const older = task("a-older");
    const apart = task("b-apart");
    const packed = [older, apart].map(({ file }) => readFileSync(packSession(file)));
    writeFileSync(older.file, words.subarray(0, 5000));
    const other = Buffer.concat([words.subarray(0, 5000), Buffer.from("{}\n")]);
    writeFileSync(apart.file, other);
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 1 });
    expect([older, apart].map(({ file }) => readFileSync(`${file}.zst`))).toEqual(packed);
    expect(readFileSync(apart.file).equals(other)).toBe(true);
    expect(jsonlFilesIn(older.dir)).toEqual([older.file]);
    expect(readFileSync(older.file).equals(words)).toBe(true);
    warned.mockRestore();
  });

  it("keep the only file of its own a task has beside a link to a longer compressed one", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { conversations, pass, task } = setup();
    const own = task("forecast");
    const elsewhere = task("open", "idle");
    const older = words.subarray(0, 5000);
    writeFileSync(own.file, older);
    symlinkSync(packSession(elsewhere.file), `${own.file}.zst`);
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 1 });
    expect(readFileSync(own.file).equals(older)).toBe(true);
    expect(readdirSync(elsewhere.dir)).toEqual([`${NAME}.zst`]);
    warned.mockRestore();
  });

  // Each happens once the compressed file has been read, before the plain one it holds all of goes.
  it.each([
    [
      "is switched for a link",
      (packed: string) => {
        renameSync(packed, `${packed}-moved`);
        symlinkSync(`${packed}-moved`, packed);
      },
    ],
    ["is gone", (packed: string) => renameSync(packed, `${packed}-moved`)],
    [
      "may be opened by older builds",
      (_: string, userData: string) => markCompressed(userData, false),
    ],
  ])("keep a plain file whose compressed one %s as the two are compared", async (_, change) => {
    const { conversations, pass, task, paths } = setup();
    const { file } = task("forecast");
    const packed = packSession(file);
    const older = words.subarray(0, 5000);
    writeFileSync(file, older);
    pass(2);
    boundary.read = () => change(packed, paths.userData);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(boundary.read).toBeUndefined();
    expect(readFileSync(file).equals(older)).toBe(true);
  });

  it("take the place of no compressed file that came while they were being compressed", async () => {
    const { conversations, pass, task } = setup();
    const { dir, file } = task("forecast");
    pass(2);
    boundary.packed = () => writeFileSync(`${file}.zst`, "another program's");
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(readFileSync(`${file}.zst`, "utf8")).toBe("another program's");
    expect(readdirSync(dir).sort()).toEqual([NAME, `${NAME}.zst`]);
  });

  // Only a file read back byte for byte takes the plain one's place.
  it("keep a file whose compressed form opens as other words, and go on with the next", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    // The first file is compressed whole and in order, with one letter of it another.
    boundary.program = `{
      const zlib = require("node:zlib");
      const compress = zlib.zstdCompressSync;
      zlib.zstdCompressSync = (bytes, options) => {
        zlib.zstdCompressSync = compress;
        const other = Buffer.from(bytes);
        other[900] ^= 1;
        return compress(other, options);
      };
    }`;
    const { conversations, pass, task } = setup();
    const wrong = task("a-wrong");
    const next = task("b-next");
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 1, failed: 1 });
    expect(readdirSync(wrong.dir)).toEqual([NAME]);
    expect(readFileSync(wrong.file).equals(words)).toBe(true);
    expect(readdirSync(next.dir)).toEqual([`${NAME}.zst`]);
    expect(warned).toHaveBeenCalledOnce();
    warned.mockRestore();
  });

  it("keep a file whose compressed name is taken and a folder that cannot be listed, and go on with the next", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { conversations, pass, task } = setup();
    const taken = task("a-taken");
    const unlisted = task("b-unlisted");
    const next = task("c-next");
    mkdirSync(join(`${taken.file}.zst`, "kept"), { recursive: true });
    chmodSync(unlisted.dir, 0o000);
    pass(2);
    try {
      expect(await conversations.sweep()).toMatchObject({ files: 1, failed: 2 });
    } finally {
      chmodSync(unlisted.dir, 0o700);
    }
    expect(readdirSync(taken.dir).sort()).toEqual([NAME, `${NAME}.zst`]);
    expect(readFileSync(taken.file).equals(words)).toBe(true);
    expect(readdirSync(next.dir)).toEqual([`${NAME}.zst`]);
    warned.mockRestore();
  });

  // A task's record never reaches a file outside its own folder.
  it("leave a linked file, a linked folder and what they lead to as they are", async () => {
    const { conversations, pass, task } = setup();
    const elsewhere = task("open", "idle");
    const linked = task("a-linked-file");
    symlinkSync(elsewhere.file, join(linked.dir, "linked.jsonl"));
    const folder = join(dirname(dirname(linked.dir)), "b-linked-folder", "sessions");
    task("b-linked-folder");
    renameSync(folder, `${folder}-own`);
    symlinkSync(elsewhere.dir, folder);
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 1, failed: 0 });
    expect(readdirSync(linked.dir).sort()).toEqual([`${NAME}.zst`, "linked.jsonl"]);
    expect(readdirSync(elsewhere.dir)).toEqual([NAME]);
  });

  it("leave what a task's own folder leads to through a link as it is", async () => {
    const { paths, conversations, pass, task } = setup();
    const elsewhere = task("open", "idle");
    const linked = task("a-linked-task");
    renameSync(dirname(linked.dir), join(paths.userData, "moved-away"));
    symlinkSync(dirname(elsewhere.dir), dirname(linked.dir));
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(readdirSync(elsewhere.dir)).toEqual([NAME]);
  });

  it("leave what the folder of all tasks leads to through a link as it is, and mark nothing", async () => {
    const { paths, conversations, pass, task } = setup();
    task("forecast");
    packSession(task("tides").file);
    markCompressed(paths.userData, false);
    const elsewhere = join(dirname(paths.userData), "another-record");
    renameSync(paths.crewmatesDir, elsewhere);
    symlinkSync(elsewhere, paths.crewmatesDir);
    pass(2);
    for (const _ of ["mark", "compress"])
      expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(readdirSync(join(elsewhere, "forecast", "sessions"))).toEqual([NAME]);
    expect(readdirSync(join(elsewhere, "tides", "sessions"))).toEqual([`${NAME}.zst`]);
    expect(marksCompressed(paths.userData)).toBe(false);
  });

  // A rest can last half an hour, and a folder may have become a link in it.
  it.each([
    ["sessions folder", (dir: string) => dir],
    ["task's folder", (dir: string) => dirname(dir)],
    ["folder of all tasks", (dir: string) => dirname(dirname(dir))],
  ])("leave what a %s switched for a link during a rest leads to as it is", async (_, switched) => {
    const from = switched(join("crewmates", "record", "sessions"));
    const { paths, conversations, pass, task } = setup({
      rest: async () => {
        renameSync(switched(own.dir), join(paths.userData, "moved-away"));
        symlinkSync(join(paths.userData, "elsewhere", from), switched(own.dir));
      },
    });
    const own = task("record");
    const elsewhere = join(paths.userData, "elsewhere", "crewmates", "record", "sessions");
    mkdirSync(elsewhere, { recursive: true });
    copyFileSync(RECORDED, join(elsewhere, NAME));
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(readdirSync(join(paths.userData, "moved-away"), { recursive: true })).toContain(
      relative(switched(own.dir), own.file),
    );
    expect(readdirSync(elsewhere)).toEqual([NAME]);
  });

  it("are written back through no link their folder was switched for as they were read", async () => {
    const { paths, task } = setup();
    const { dir, file } = task("forecast");
    const packed = packSession(file);
    const elsewhere = join(paths.userData, "elsewhere");
    let written = false;
    boundary.unpacked = async () => {
      written = true;
    };
    boundary.read = () => {
      renameSync(dir, elsewhere);
      symlinkSync(elsewhere, dir);
    };
    await unpackSessionsAhead(dir);
    expect(readdirSync(elsewhere)).toEqual([basename(packed)]);
    expect(written).toBe(false);
  });

  // One pass over a long backlog lasts days.
  it("stay plain for a day after a task reopened during the pass closed again", async () => {
    const { conversations, tasks, pass, task } = setup({
      holdsOutsideWords: async () => {
        if (reopen) {
          tasks.starts.dispatch("forecast", {
            workspace: { repoDir: "/work", worktreeDir: "/work/forecast", branch: "inf/forecast" },
            accountId: null,
            assignee: "crewmate 1",
          });
          tasks.close("forecast", { status: "dropped", reason: "discarded", actor: "captain" });
        }
        reopen = false;
        return false;
      },
    });
    let reopen = true;
    const { dir } = task("forecast");
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(readdirSync(dir)).toEqual([NAME]);
    pass(1.01);
    expect(await conversations.sweep()).toMatchObject({ files: 1 });
  });

  // An earlier version of the app counts a conversation as cleaned though it reads no compressed file.
  it("stay plain while they hold words from outside", async () => {
    const holding = new Set<string>();
    const { conversations, pass, task } = setup({
      holdsOutsideWords: async (file) => holding.has(file),
    });
    const { dir, file } = task("forecast");
    holding.add(file);
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(readdirSync(dir)).toEqual([NAME]);
    holding.clear();
    expect(await conversations.sweep()).toMatchObject({ files: 1 });
  });

  it("wait before the first file, and between two, for as long as the processors are busy", async () => {
    const shares = [0.02, 0.05, 0.4, 0.4];
    let looks = 0;
    const rests: [long: boolean, firstPlain: boolean][] = [];
    const { paths, conversations, pass, task } = setup({
      rest: async (ms) => {
        rests.push([ms >= 30_000, existsSync(join(crewmateSessionsDir(paths, "one"), NAME))]);
      },
      processors: idleAt(() => {
        looks += 1;
        return shares[Math.floor((looks - 1) / 2)] ?? 0.4;
      }),
    });
    task("one");
    task("two");
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 2 });
    // Busy at the first look and the second, idle at the third; then the next file's own rest.
    expect(rests).toEqual([
      [false, true],
      [true, true],
      [true, true],
      [false, false],
    ]);
  });

  it("rest as long as a slow file took, whether or not it was compressed, and longer for each slow one after it", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    // What each file takes: a disk under load, then one at rest.
    const took = [90_000, 90_000, 90_000, 40];
    let looks = 0;
    let at = 0;
    const { conversations, pass, rests, task } = setup({
      elapsed: () => {
        if (looks++ % 2 === 1) at += took.shift() ?? 0;
        return at;
      },
    });
    const places = ["a", "b", "c", "d", "e"].map((id) => task(id));
    chmodSync(places[1]?.file ?? "", 0o000);
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 4, failed: 1 });
    expect(rests).toEqual([250, 90_000, 90_000, 120_000, 250]);
    warned.mockRestore();
  });

  // A move of the record copies its files one last time once the stop settles, and fails over one that goes.
  it("stop for a quit or a move of the record with a file compressed whole and not yet in place", async () => {
    const { conversations, pass, task } = setup();
    const { dir, file } = task("forecast");
    pass(2);
    let stopped: Promise<void> | undefined;
    let parts = 0;
    boundary.packed = () => {
      parts = partsIn(dir).length;
      stopped = conversations.stop();
    };
    const sweep = conversations.sweep();
    expect(await sweep).toMatchObject({ files: 0, failed: 0 });
    await stopped;
    expect(parts).toBe(1);
    expect(readdirSync(dir)).toEqual([NAME]);
    expect(readFileSync(file).equals(words)).toBe(true);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
  });

  // A thread started after the stop ended the last one would outlive it.
  it("start no thread for a file whose words were being looked at when they stopped, and stop only after that look", async () => {
    let stopped: Promise<unknown> | undefined;
    const ended: string[] = [];
    const { conversations, pass, task } = setup({
      holdsOutsideWords: async () => {
        stopped = conversations.stop().then(() => ended.push("stop"));
        // A stop that waits for nothing settles before the event loop's next turn.
        await new Promise((turn) => setImmediate(turn));
        ended.push("look");
        return false;
      },
    });
    const { dir } = task("forecast");
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    await stopped;
    expect(ended).toEqual(["look", "stop"]);
    expect(boundary.threads).toBe(0);
    expect(readdirSync(dir)).toEqual([NAME]);
  });

  it("stop at once while they wait for a busy computer", async () => {
    let looks = 0;
    let stopped: Promise<void> | undefined;
    const { conversations, pass, task } = setup({
      rest: undefined,
      processors: idleAt(() => {
        looks += 1;
        // The first rest is over by then, and the long one for a busy computer begins.
        if (looks === 3)
          setImmediate(() => {
            stopped = conversations.stop();
          });
        return 0;
      }),
    });
    const { dir } = task("forecast");
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    await stopped;
    expect(looks).toBe(4);
    expect(readdirSync(dir)).toEqual([NAME]);
  });

  // A record on the move is frozen: its last copy fails over a file that comes or goes.
  it("change form for no reader once stopped, one part way through included, until the record opens again", async () => {
    const { paths, tasks, task } = setup();
    const { dir, file } = task("forecast");
    packSession(file);
    const stop = startClosedConversations(
      { paths, tasks, held: () => false, holdsOutsideWords: async () => false },
      { now: Date.now, register: () => () => {} },
    );
    let goOn = () => {};
    const written = new Promise<void>((reached) => {
      boundary.unpacked = () => {
        reached();
        return new Promise((resolve) => {
          goOn = resolve;
        });
      };
    });
    const reading = unpackSessionsAhead(dir).then(
      () => "read",
      () => "refused",
    );
    await written;
    expect(partsIn(dir)).toHaveLength(1);
    const stopping = stop().then(() => readdirSync(dir));
    goOn();
    // What stood there when the stop settled, and nothing after it.
    const frozen = await stopping;
    expect(frozen).toEqual([`${NAME}.zst`]);
    expect(await reading).toBe("refused");
    await expect(unpackSessionsAhead(dir)).rejects.toThrow();
    expect(() => jsonlFilesIn(dir)).toThrow();
    expect(readdirSync(dir)).toEqual(frozen);

    beginUnpacking(paths.crewmatesDir);
    expect(jsonlFilesIn(dir)).toEqual([file]);
  });

  it("have a part file an ended run left removed, and no other", async () => {
    const { conversations, pass, task } = setup();
    const { dir } = task("forecast");
    // Of a conversation written back, whose file has since gone: no later part file takes its name.
    const left = "earlier.jsonl.0b2f7f0e-5c1d-4f0a-9a56-2f6f4a7f3c11.part";
    writeFileSync(join(dir, left), words.subarray(0, 900));
    writeFileSync(join(dir, "download.part"), "another program's");
    pass(2);
    await conversations.sweep();
    expect(readdirSync(dir).sort()).toEqual([`${NAME}.zst`, "download.part"]);
  });
});
