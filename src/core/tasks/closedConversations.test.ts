import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { openInMemoryDatabase } from "../storage/db";
import { jsonlFilesIn } from "../storage/sessionReader";
import { ClosedConversations, type ClosedConversationsOptions } from "./closedConversations";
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
    now,
    processors: idleAt(() => 0.6),
    rest: async (ms) => {
      rests.push(ms);
    },
    ...options,
  });
  return {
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
        if (asks === 2 && place) change(place);
        return false;
      },
    });
    place = task("forecast");
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
    await vi.waitFor(() => expect(readdirSync(place?.dir ?? "")).toEqual([NAME]));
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

  it("wait between two files for as long as the processors are busy", async () => {
    const shares = [0.02, 0.05, 0.4, 0.4];
    let looks = 0;
    const { conversations, pass, rests, task } = setup({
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
    expect(rests.map((ms) => ms >= 30_000)).toEqual([false, true, true, false]);
  });

  // A move of the record copies its files one last time once the stop settles, and fails over one that goes.
  it("stop at once for a quit or a move of the record, a file being compressed included", async () => {
    let stopping: Promise<void> | undefined;
    const { conversations, pass, task } = setup({
      held: () => {
        // The thread has the file by then, and has yet to start.
        setImmediate(() => {
          stopping = conversations.stop();
        });
        return false;
      },
    });
    const { dir, file } = task("forecast");
    pass(2);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 1 });
    await stopping;
    expect(readFileSync(file).equals(words)).toBe(true);
    expect(readdirSync(dir)).not.toContain(`${NAME}.zst`);
    expect(await conversations.sweep()).toMatchObject({ files: 0, failed: 0 });
  });

  it("have a part file an ended run left removed", async () => {
    const { conversations, pass, task } = setup();
    const { dir } = task("forecast");
    // Of a conversation written back, whose file has since gone: no later part file takes its name.
    writeFileSync(join(dir, "earlier.jsonl.part"), words.subarray(0, 900));
    pass(2);
    await conversations.sweep();
    expect(readdirSync(dir)).toEqual([`${NAME}.zst`]);
  });
});
