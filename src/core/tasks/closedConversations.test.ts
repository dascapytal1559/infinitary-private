import {
  appendFileSync,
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
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { packSession } from "../../../tests/helpers/packedSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { openInMemoryDatabase } from "../storage/db";
import { beginUnpacking, unpackSessionsAhead } from "../storage/packedSessions";
import { jsonlFilesIn } from "../storage/sessionReader";
import {
  ClosedConversations,
  type ClosedConversationsOptions,
  startClosedConversations,
} from "./closedConversations";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";

/**
 * The approved part's goal (INF-1547): a day after a task closes, its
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

/** Settles once a part file stands in the folder: a conversation is changing form. */
async function partIn(dir: string): Promise<void> {
  while (!readdirSync(dir).some((name) => name.endsWith(".part")))
    await new Promise((next) => setImmediate(next));
}

function setup(options: Partial<ClosedConversationsOptions> = {}) {
  const paths = appPathsFor(scratchDir("closed-conversations-"));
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

  // Each happens after the thread read the file and before the pass lets it go.
  it.each([
    ["grew", ({ file }: { file: string }) => appendFileSync(file, "{}\n")],
    [
      "is written again at the same length",
      ({ file }: { file: string }) => writeFileSync(file, words),
    ],
  ])("keep a file that %s while it was being compressed", async (_, change) => {
    let place: ReturnType<ReturnType<typeof setup>["task"]> | undefined;
    let asks = 0;
    const { conversations, pass, task } = setup({
      held: () => {
        asks += 1;
        // Asked before the rest, after it, and once the thread is done.
        if (asks === 3 && place) change(place);
        return false;
      },
    });
    place = task("forecast");
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    expect(readdirSync(place.dir)).toEqual([NAME]);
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

  // Review of INF-1547: a task's record never reaches a file outside its own folder.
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
  it("stop at once for a quit or a move of the record, a file being compressed included", async () => {
    const { conversations, pass, task } = setup();
    const { dir, file } = task("forecast");
    // Long enough that the thread is still at work when its part file is seen.
    const long = Buffer.concat(Array.from({ length: 40 }, () => words));
    writeFileSync(file, long);
    pass(2);
    const sweep = conversations.sweep();
    await partIn(dir);
    await conversations.stop();
    expect(readdirSync(dir)).toEqual([NAME]);
    expect(readFileSync(file).equals(long)).toBe(true);
    expect(await sweep).toMatchObject({ files: 0, failed: 0 });
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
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
    const reading = unpackSessionsAhead(dir).then(
      () => "read",
      () => "refused",
    );
    await partIn(dir);
    await stop();
    const frozen = readdirSync(dir);
    expect(await reading).toBe("refused");
    expect(frozen).toEqual([`${NAME}.zst`]);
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
