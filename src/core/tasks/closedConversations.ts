import type { Stats } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import { hostEnv } from "../hostEnv";
import type { Ticker } from "../orchestrator/ticker";
import { type AppPaths, crewmateSessionsDir } from "../paths";
import {
  changeForm,
  isUnchanged,
  PACKING,
  PART_SUFFIX,
  packedPathOf,
  UNPACKING,
} from "../storage/packedSessions";
import { TaskService } from "./taskService";

/**
 * Compresses the conversations of tasks closed for a day
 * (docs/task-retention.md, "Closed conversations, compressed"), one file at a
 * time, and never one a reader wrote back within the day. `packedSessions.ts`
 * owns the form and every reader's way back to the plain file.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Under a disk block there is nothing to save. */
const SMALLEST_BYTES = 4096;

/** One read and one write each hold a file whole, so a longer one stays as it is. */
const LARGEST_BYTES = 1024 * 1024 * 1024;

/** A part file this old belongs to a run that ended before it could remove it. */
const LEFT_PART_MS = 60 * 60 * 1000;

const SHORTEST_REST_MS = 250;
const BUSY_REST_MS = 30_000;
const BUSY_IDLE_SHARE = 0.1;

/**
 * A tenth of what one file takes on a Mac at rest (25 MB a second): this
 * slow, the disk or the processors are giving their time to something else.
 */
const SLOW_BYTES_PER_MS = 2_500;
const SLOW_AFTER_MS = 1_000;

/** A packed file as the thread left it beside the plain one, and that one as it was when read. */
type Packed = Pick<Stats, "ino" | "size" | "mtimeMs" | "ctimeMs"> & { bytes: number; ms: number };

export type ClosedConversationsPass = {
  files: number;
  /** What those files took before, and take now. */
  plainBytes: number;
  packedBytes: number;
  failed: number;
};

export type ClosedConversationsOptions = {
  paths: Pick<AppPaths, "crewmatesDir">;
  tasks: Pick<TaskService, "get" | "listClosedRetentionFields">;
  /** A conversation is open, or its task is on its way to another computer. */
  held: (taskId: string) => boolean;
  now: () => number;
  /** Time every processor spent idle, and in all, since the computer started. */
  processors?: () => { idle: number; all: number };
  rest?: (ms: number) => Promise<unknown>;
};

/** The thread's work on one file, as plain JavaScript a worker evaluates, like the transcript copy thread's. */
const CORE = `
function packFile(fs, zlib, { file, part, packing, unpacking }) {
  const started = performance.now();
  const { ino, size, mtimeMs, ctimeMs, atime, mtime, mode } = fs.statSync(file);
  const bytes = fs.readFileSync(file);
  const packed = zlib.zstdCompressSync(bytes, packing);
  const out = fs.openSync(part, "w", mode & 0o777);
  try {
    fs.writeFileSync(out, packed);
    fs.fsyncSync(out);
  } finally {
    fs.closeSync(out);
  }
  fs.utimesSync(part, atime, mtime);
  if (!zlib.zstdDecompressSync(fs.readFileSync(part), unpacking).equals(bytes))
    throw new Error("the compressed file does not read back as the conversation");
  return { ino, size, mtimeMs, ctimeMs, bytes: packed.length, ms: performance.now() - started };
}
`;

const THREAD = `
const { parentPort } = require("node:worker_threads");
parentPort.on("message", (job) => {
  let answer;
  try {
    answer = { packed: packFile(require("node:fs"), require("node:zlib"), job) };
  } catch (error) {
    answer = { failed: String(error && error.message), code: error && error.code };
  }
  parentPort.postMessage(answer);
});
`;

export class ClosedConversations {
  private running: Promise<ClosedConversationsPass> | undefined;
  private thread: Worker | undefined;
  private stopped = false;

  constructor(private readonly options: ClosedConversationsOptions) {}

  /** One pass over every closed task, or the pass already under way. */
  sweep(): Promise<ClosedConversationsPass> {
    this.running ??= this.pass().finally(() => {
      this.running = undefined;
      void this.thread?.terminate();
      this.thread = undefined;
    });
    return this.running;
  }

  /**
   * Ends the pass for good, settling once nothing here writes: a move of the
   * record copies its files one last time after this. The part file it leaves
   * goes along and is removed by a later pass.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.thread?.terminate();
  }

  private async pass(): Promise<ClosedConversationsPass> {
    const done = { files: 0, plainBytes: 0, packedBytes: 0, failed: 0 };
    const { tasks, now, paths } = this.options;
    for (const { id } of tasks.listClosedRetentionFields(null, now() - DAY_MS)) {
      const dir = crewmateSessionsDir(paths, id);
      for (const name of await readdir(dir).catch(() => [])) {
        if (this.stopped) return done;
        const file = join(dir, name);
        if (name.endsWith(PART_SUFFIX)) await this.removeLeft(file);
        if (!name.endsWith(".jsonl") || !(await this.due(id, file))) continue;
        const packed = await this.pack(file).catch((caught: unknown) => {
          if (!this.stopped && done.failed === 0)
            console.warn("[tasks] a closed task's conversation stays as it is:", caught);
          done.failed += 1;
          return undefined;
        });
        if (packed && this.put(id, file, packed)) {
          done.files += 1;
          done.plainBytes += packed.size;
          done.packedBytes += packed.bytes;
        }
        await this.restAfter(packed);
      }
    }
    return done;
  }

  private mayPack(id: string): boolean {
    const record = this.options.tasks.get(id);
    return (
      !this.stopped &&
      record !== undefined &&
      TaskService.isClosed(record) &&
      !this.options.held(id)
    );
  }

  private async due(id: string, file: string): Promise<boolean> {
    const facts = await stat(file).catch(() => undefined);
    return (
      facts?.isFile() === true &&
      facts.size >= SMALLEST_BYTES &&
      facts.size <= LARGEST_BYTES &&
      // The change time, since a file written back keeps its modification time.
      this.options.now() - facts.ctimeMs >= DAY_MS &&
      this.mayPack(id)
    );
  }

  /**
   * Lets the plain file go for its packed one. Nothing yields from the first
   * look to the last, so no turn opens or adds to the conversation between them.
   */
  private put(id: string, file: string, packed: Packed): boolean {
    const part = partOf(file);
    if (this.stopped) return false;
    if (!this.mayPack(id) || !isUnchanged(file, packed)) {
      void rm(part, { force: true });
      return false;
    }
    changeForm(part, packedPathOf(file), file);
    return true;
  }

  private async pack(file: string): Promise<Packed> {
    const thread = this.openThread();
    const part = partOf(file);
    const answer = await new Promise<{ packed: Packed } | { failed: string; code?: string }>(
      (resolve, reject) => {
        const ended = () => reject(new Error("the compressing thread stopped"));
        thread.once("exit", ended);
        thread.once("message", (message) => {
          thread.off("exit", ended);
          resolve(message);
        });
        // After the listeners: adding a worker's first "message" listener refs it again in Node.
        thread.unref();
        thread.postMessage({ file, part, packing: PACKING, unpacking: UNPACKING });
      },
    );
    if ("packed" in answer) return answer.packed;
    await rm(part, { force: true });
    throw Object.assign(new Error(answer.failed), { code: answer.code });
  }

  private openThread(): Worker {
    if (this.thread) return this.thread;
    const thread = new Worker(`${CORE}\n${THREAD}`, { eval: true, env: hostEnv() });
    thread.on("error", () => {});
    thread.once("exit", () => {
      if (this.thread === thread) this.thread = undefined;
    });
    this.thread = thread;
    return thread;
  }

  /**
   * Rests at least as long as the file took, so the pass takes at most half
   * of one processor, and goes on resting while the computer is busy.
   */
  private async restAfter(packed: Packed | undefined): Promise<void> {
    const { rest = restFor, processors = processorTimes } = this.options;
    const worked = packed?.ms ?? 0;
    const slow = worked > SLOW_AFTER_MS && (packed?.size ?? 0) / worked < SLOW_BYTES_PER_MS;
    for (let ms = slow ? BUSY_REST_MS : Math.max(worked, SHORTEST_REST_MS); ; ms = BUSY_REST_MS) {
      const before = processors();
      await rest(ms);
      const after = processors();
      const idle = (after.idle - before.idle) / Math.max(1, after.all - before.all);
      if (this.stopped || idle >= BUSY_IDLE_SHARE) return;
    }
  }

  private async removeLeft(part: string): Promise<void> {
    const facts = await stat(part).catch(() => undefined);
    if (facts && this.options.now() - facts.ctimeMs >= LEFT_PART_MS)
      await rm(part, { force: true });
  }
}

function partOf(file: string): string {
  return `${packedPathOf(file)}${PART_SUFFIX}`;
}

function restFor(ms: number): Promise<unknown> {
  return sleep(ms, undefined, { ref: false });
}

function processorTimes(): { idle: number; all: number } {
  const times = { idle: 0, all: 0 };
  for (const cpu of cpus()) {
    times.idle += cpu.times.idle;
    for (const spent of Object.values(cpu.times)) times.all += spent;
  }
  return times;
}

/** Home wiring: an hourly pass, whose first one takes every task closed before it. Answers its stop. */
export function startClosedConversations(
  options: Pick<ClosedConversationsOptions, "paths" | "tasks" | "held">,
  ticker: Pick<Ticker, "now" | "register">,
): () => Promise<void> {
  const conversations = new ClosedConversations({ ...options, now: ticker.now });
  ticker.register("closed-conversations", 60 * 60 * 1000, () => {
    void conversations.sweep().then(
      ({ files, plainBytes, packedBytes, failed }) => {
        if (files + failed > 0)
          console.info(
            `[infinitary] compressed ${files} files of closed tasks' conversations from ${plainBytes} to ${packedBytes} bytes; ${failed} failed`,
          );
      },
      // i18n-exempt: a line in the app's own log, read in English like its others
      (error) =>
        console.warn("[infinitary] closed tasks' conversations were left as they are:", error),
    );
  });
  return () => conversations.stop();
}
