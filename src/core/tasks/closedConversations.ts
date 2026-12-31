import { rmSync, type Stats } from "node:fs";
import { lstat, rm } from "node:fs/promises";
import { cpus } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import { entriesOf, kindAt } from "../files/noFollow";
import { hostEnv } from "../hostEnv";
import type { Ticker } from "../orchestrator/ticker";
import { type AppPaths, crewmateSessionsDir } from "../paths";
import {
  changeForm,
  endUnpacking,
  type FileFacts,
  fullerFormAhead,
  isGone,
  isOwnSessions,
  isPacked,
  isPart,
  isUnchanged,
  LONGEST_PACKABLE,
  PACKING,
  packedPathOf,
  partPathOf,
  savedBytesAhead,
  UNPACKING,
} from "../storage/packedSessions";
import { markCompressed, marksCompressed } from "../storage/savedDataCompatibility";
import { keptRecords } from "../update/forkRecordCopy";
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

/** The disk says how busy it is only by how long a file takes, so a slow one is tried again ever later, up to this. */
const LONGEST_REST_MS = 32 * 60 * 1000;

/** A whole part file as the thread left it. */
type Packed = FileFacts & { part: string };

export type ClosedConversationsPass = {
  files: number;
  /** What those files took before, and take now. */
  plainBytes: number;
  packedBytes: number;
  failed: number;
};

export type ClosedConversationsOptions = {
  paths: Pick<AppPaths, "crewmatesDir" | "userData">;
  tasks: Pick<TaskService, "get" | "listClosedRetentionFields">;
  /** A conversation is open, or its task is on its way to another computer. */
  held: (taskId: string) => boolean;
  /** The file holds words from outside, which go once their days pass (`SavedOutsideData.holdsWords`). */
  holdsOutsideWords: (file: string) => Promise<boolean>;
  now: () => number;
  /** Time every processor spent idle, and in all, since the computer started. */
  processors?: () => { idle: number; all: number };
  rest?: (ms: number, signal: AbortSignal) => Promise<unknown>;
  /** The time a file's work is measured by. */
  elapsed?: () => number;
};

/** The thread's work on one file, as plain JavaScript a worker evaluates, like the transcript copy thread's. */
// i18n-exempt: a program, whose one sentence is an error for the app's own log
const CORE = `
function packFile(fs, zlib, { file, part, packing, unpacking }) {
  const { atime, mtime, mode } = fs.lstatSync(file);
  const bytes = fs.readFileSync(file);
  const out = fs.openSync(part, "wx", mode & 0o777);
  let written;
  try {
    fs.writeFileSync(out, zlib.zstdCompressSync(bytes, packing));
    fs.futimesSync(out, atime, mtime);
    fs.fsyncSync(out);
    written = fs.fstatSync(out);
  } finally {
    fs.closeSync(out);
  }
  if (!zlib.zstdDecompressSync(fs.readFileSync(part), unpacking).equals(bytes))
    throw new Error("the compressed file does not read back as the conversation");
  const { ino, size, mtimeMs, ctimeMs } = written;
  return { part, ino, size, mtimeMs, ctimeMs };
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
  private readonly stopping = new AbortController();
  /** What the last file's work earns before the next one starts. */
  private owed = SHORTEST_REST_MS;
  /** Slow files since the last that was not. */
  private slow = 0;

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

  /** Ends the pass for good, settling once nothing here writes or removes a file. */
  async stop(): Promise<void> {
    this.stopping.abort();
    await this.thread?.terminate();
    await this.running?.catch(() => {});
  }

  private get stopped(): boolean {
    return this.stopping.signal.aborted;
  }

  /** One folder or file that fails is counted and left for the next pass, and the rest go on. */
  private async pass(): Promise<ClosedConversationsPass> {
    const done = { files: 0, plainBytes: 0, packedBytes: 0, failed: 0 };
    const { tasks, now, paths } = this.options;
    const marked = marksCompressed(paths.userData);
    const failed = (caught: unknown) => {
      if (this.stopped) return;
      if (done.failed === 0)
        console.warn("[tasks] a closed task's conversation stays as it is:", caught);
      done.failed += 1;
    };
    // Its files would be another record's, whose marker is not this one's to raise.
    if ((await kindAt(paths.crewmatesDir)) !== "folder") return done;
    for (const { id } of tasks.listClosedRetentionFields(null, now() - DAY_MS)) {
      const dir = crewmateSessionsDir(paths, id);
      try {
        // A folder that is a link, or stands in one, holds another record's files.
        if ((await kindAt(dirname(dir))) !== "folder" || (await kindAt(dir)) !== "folder") continue;
        for (const { name, kind } of await entriesOf(dir)) {
          if (this.stopped) return done;
          if (kind !== "file") continue;
          const file = join(dir, name);
          // A compressed file with no mark is one whose marker was lost: no copy or move takes it until it is back.
          if (!marked && (isPacked(file) || (await this.due(id, file)))) {
            // Once a pass: every later file would meet the same failure.
            await this.keepOlderBuildsOut().catch(failed);
            return done;
          }
          await this.take(id, file, done).catch(failed);
        }
      } catch (caught) {
        failed(caught);
      }
    }
    return done;
  }

  /**
   * Marks the record before its first conversation is compressed, and leaves
   * that to the next pass: a copy of the record then has the mark before any
   * compressed file, and an update that goes back to the older app by itself
   * does so before either. The copies kept to go back to are marked first,
   * since putting one back would otherwise let that app in.
   */
  private async keepOlderBuildsOut(): Promise<void> {
    const { userData } = this.options.paths;
    const kept = await keptRecords(userData);
    if (this.stopped) return;
    for (const dir of [...kept, userData]) markCompressed(dir, true);
  }

  private async take(id: string, file: string, done: ClosedConversationsPass): Promise<void> {
    if (isPart(file)) return this.removeLeft(file);
    if (!(await this.due(id, file))) return;
    await this.restUntilCalm();
    // Looked at again after the rest, and before its words are, so nothing written since is let go.
    const was = await this.due(id, file);
    if (!was) return;
    const { elapsed = () => performance.now() } = this.options;
    const started = elapsed();
    try {
      if (await this.options.holdsOutsideWords(file)) return;
      const beside = await standing(packedPathOf(file));
      if (beside && !beside.isFile())
        throw new Error(`${file} has something else under its compressed name`);
      const fuller = beside
        ? await fullerFormAhead(file, await savedBytesAhead(packedPathOf(file)))
        : "plain";
      if (!fuller) throw new Error(`${file} and its compressed form each have words of their own`);
      // Again, since a stop meanwhile has ended the thread for good.
      if (!this.mayPack(id, file)) return;
      if (fuller === "packed") {
        if (this.mayLetGo(id, file, was, beside)) rmSync(file);
        return;
      }
      const packed = await this.pack(file);
      try {
        if (!this.mayLetGo(id, file, was, beside)) return;
        changeForm(packed.part, packed, packedPathOf(file), file);
      } finally {
        await rm(packed.part, { force: true });
      }
      done.files += 1;
      done.plainBytes += was.size;
      done.packedBytes += packed.size;
    } finally {
      this.owe(elapsed() - started, was.size);
    }
  }

  /**
   * Read anew each time: a pass over a long backlog lasts days, in which a
   * task may have reopened and closed again, or its folder become a link.
   */
  private mayPack(id: string, file: string): boolean {
    const { tasks, held, now } = this.options;
    const record = tasks.get(id);
    return (
      record !== undefined &&
      TaskService.isClosed(record) &&
      record.closedAt !== null &&
      now() - record.closedAt >= DAY_MS &&
      isOwnSessions(dirname(file)) &&
      !held(id) &&
      !this.stopped
    );
  }

  /** The file as it stands, when it may be compressed now. */
  private async due(id: string, file: string): Promise<Stats | undefined> {
    const facts = file.endsWith(".jsonl") ? await standing(file) : undefined;
    return facts?.isFile() &&
      facts.size >= SMALLEST_BYTES &&
      facts.size <= LONGEST_PACKABLE &&
      // The change time, since a file written back keeps its modification time.
      this.options.now() - facts.ctimeMs >= DAY_MS &&
      this.mayPack(id, file)
      ? facts
      : undefined;
  }

  /**
   * Whether the plain file may go for its packed one, or a new packed one take
   * the name of the one that stood `beside` it. Nothing may yield between this
   * look and that, so no turn opens or adds to the conversation meanwhile.
   */
  private mayLetGo(id: string, file: string, was: Stats, beside: Stats | undefined): boolean {
    const packed = packedPathOf(file);
    return (
      this.mayPack(id, file) &&
      isUnchanged(file, was) &&
      (beside ? isUnchanged(packed, beside) : isGone(packed)) &&
      // The command that takes the mark away runs only with the app closed. Should it go all the same, an older build may open the record.
      marksCompressed(this.options.paths.userData)
    );
  }

  private async pack(file: string): Promise<Packed> {
    const thread = this.openThread();
    const part = partPathOf(file);
    try {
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
      throw Object.assign(new Error(answer.failed), { code: answer.code });
    } catch (caught) {
      await rm(part, { force: true });
      throw caught;
    }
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
   * At least as long as the file took, done or failed, so the pass takes at
   * most half of one processor, and twice as long again for each slow file
   * after another.
   */
  private owe(worked: number, bytes: number): void {
    const slow = worked > SLOW_AFTER_MS && bytes / worked < SLOW_BYTES_PER_MS;
    this.slow = slow ? this.slow + 1 : 0;
    const backoff = slow ? Math.min(BUSY_REST_MS * 2 ** (this.slow - 1), LONGEST_REST_MS) : 0;
    this.owed = Math.max(worked, backoff, SHORTEST_REST_MS);
  }

  /** Rests what the last file earned, and goes on resting while the computer is busy. */
  private async restUntilCalm(): Promise<void> {
    const { rest = restFor, processors = processorTimes } = this.options;
    for (let ms = this.owed; !this.stopped; ms = BUSY_REST_MS) {
      const before = processors();
      await rest(ms, this.stopping.signal);
      const after = processors();
      const idle = (after.idle - before.idle) / Math.max(1, after.all - before.all);
      if (idle >= BUSY_IDLE_SHARE) return;
    }
  }

  private async removeLeft(part: string): Promise<void> {
    const facts = await standing(part);
    if (facts && this.options.now() - facts.ctimeMs >= LEFT_PART_MS && isOwnSessions(dirname(part)))
      await rm(part, { force: true });
  }
}

/** What stands at `path`, a link as itself; undefined once it is gone. */
async function standing(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch (caught) {
    if ((caught as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw caught;
  }
}

function restFor(ms: number, signal: AbortSignal): Promise<unknown> {
  // It fails only once the pass is to end, which the pass asks for itself.
  return sleep(ms, undefined, { ref: false, signal }).catch(() => {});
}

function processorTimes(): { idle: number; all: number } {
  const times = { idle: 0, all: 0 };
  for (const cpu of cpus()) {
    times.idle += cpu.times.idle;
    for (const spent of Object.values(cpu.times)) times.all += spent;
  }
  return times;
}

/**
 * Home wiring: an hourly pass over every task closed for a day. The first that
 * finds a conversation due only marks the record; the next, an hour later,
 * begins to compress. Answers its stop, after which no conversation here
 * changes form, by the pass or by a reader.
 */
export function startClosedConversations(
  options: Pick<ClosedConversationsOptions, "paths" | "tasks" | "held" | "holdsOutsideWords">,
  ticker: Pick<Ticker, "now" | "register">,
): () => Promise<void> {
  const conversations = new ClosedConversations({ ...options, now: ticker.now });
  const { crewmatesDir } = options.paths;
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
  return async () => {
    await Promise.all([conversations.stop(), endUnpacking(crewmatesDir)]);
  };
}
