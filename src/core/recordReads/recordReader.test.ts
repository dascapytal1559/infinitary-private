import { afterEach, describe, expect, it, vi } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { AT } from "../../../tests/helpers/placedWorkRecord";
import type { HostChildProcess, HostChildSpawner } from "../host";
import { usageReads } from "../storage/homeUsage";
import { selectTasks } from "../storage/taskSelection";
import { UsageStore } from "../storage/usageStore";
import { seedTask } from "../tasks/seedTask";
import { queryTasksAsync } from "../tasks/taskQuery";
import { TaskService } from "../tasks/taskService";
import type { RecordChild, RecordParent, RecordRead } from "./protocol";
import { RecordReadEngine } from "./recordEngine";
import { RECORD_READER_TIMEOUTS, RecordReader } from "./recordReader";

/** The transport boundary only: readiness and replies are controlled by each case. */
class Peer implements HostChildProcess {
  readonly pid = undefined;
  readonly sent: RecordParent[] = [];
  opened = false;
  ended = false;
  readonly kill = vi.fn(() => this.exit());
  private message: (message: unknown) => void = () => {};
  private readonly exits: ((code: number | null) => void)[] = [];
  postMessage(message: unknown) {
    this.sent.push(message as RecordParent);
  }
  onMessage(listener: (message: unknown) => void) {
    this.message = listener;
  }
  onExit(listener: (code: number | null) => void) {
    this.exits.push(listener);
  }
  emit(message: RecordChild) {
    if (message.type === "ready") this.opened = true;
    this.message(message);
  }
  exit() {
    this.ended = true;
    for (const exit of this.exits) exit(null);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// Regression: a hung read must be bounded and a task search's error preserved.
describe("record reader failure boundaries", () => {
  it.each(["open", "answer"] as const)(
    "bounds a hung %s, says so, and recovers search",
    async (phase) => {
      vi.useFakeTimers();
      vi.setSystemTime(AT);
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const peers: Peer[] = [];
      const spawner: HostChildSpawner = {
        spawn: () => {
          const peer = new Peer();
          peers.push(peer);
          return peer;
        },
      };
      const db = freshDatabase();
      const reader = new RecordReader(spawner, "record.sqlite");
      try {
        const tasks = new TaskService({ db, now: () => AT });
        seedTask(tasks, { id: "resume", title: "Audit session report", status: "running" });
        const reach = {
          select: (input: Parameters<typeof reader.tasks>[0]) => reader.tasks(input),
        };
        const searching = queryTasksAsync(
          tasks,
          { text: "Audit" },
          undefined,
          undefined,
          undefined,
          reach,
        );
        const failedSearch = expect(searching).rejects.toThrow(`did not ${phase} in time`);
        if (!peers[0]) throw new Error("reader did not open its transport");
        if (phase === "open") await vi.advanceTimersByTimeAsync(RECORD_READER_TIMEOUTS.openMs);
        // Each hung process ends only what it was reading, so the next one hangs too until none waits.
        else
          for (const hung of peers) {
            hung.emit({ type: "ready" });
            await vi.advanceTimersByTimeAsync(RECORD_READER_TIMEOUTS.answerMs);
          }
        await failedSearch;
        for (const hung of peers) expect(hung.kill).toHaveBeenCalledTimes(1);

        const before = peers.length;
        const recovered = queryTasksAsync(
          tasks,
          { text: "Audit" },
          undefined,
          undefined,
          undefined,
          reach,
        );
        const next = peers[before];
        if (!next) throw new Error("reader did not reopen after failure");
        next.emit({ type: "ready" });
        await vi.advanceTimersByTimeAsync(0);
        const batch = next.sent.find((message) => message.type === "batch");
        if (batch?.type !== "batch") throw new Error("reopened reader did not send search");
        for (const read of batch.reads) {
          if (read.request.kind !== "tasks") throw new Error("unexpected recovery request");
          next.emit({ type: "answer", id: read.id, answer: selectTasks(db, read.request.input) });
        }
        expect((await recovered).rows.map((task) => task.task_id)).toEqual(["resume"]);
      } finally {
        await reader.dispose();
        db.close();
      }
      expect(vi.getTimerCount()).toBe(0);
    },
  );
});

// INF-14715's plan, part record-reads-lighter: the always-on record process
// held about 55 MB at rest, so it goes when idle and starts on the next read.
describe("the record reader's process at rest", () => {
  it("lets its process go after the idle spell, keeps it while reads come, and starts one on the next read", async () => {
    vi.useFakeTimers();
    const peers: Peer[] = [];
    const reader = new RecordReader(
      {
        spawn: () => {
          const peer = new Peer();
          peers.push(peer);
          return peer;
        },
      },
      "record.sqlite",
    );
    const answer = async (peer: Peer) => {
      await vi.advanceTimersByTimeAsync(0);
      const batch = peer.sent.findLast((message) => message.type === "batch");
      if (batch?.type !== "batch") throw new Error("the reader sent no batch");
      for (const read of batch.reads)
        peer.emit({ type: "answer", id: read.id, answer: { nextRowid: null } });
    };
    try {
      const first = reader.warmTable("tasks", 0, 100);
      const [peer] = peers;
      if (!peer) throw new Error("the first read started no process");
      peer.emit({ type: "ready" });
      await answer(peer);
      expect(await first).toBeNull();

      // A read just inside the spell keeps the same process and starts the spell again.
      await vi.advanceTimersByTimeAsync(RECORD_READER_TIMEOUTS.idleMs - 1);
      const second = reader.warmTable("tasks", 0, 100);
      await answer(peer);
      expect(await second).toBeNull();
      await vi.advanceTimersByTimeAsync(RECORD_READER_TIMEOUTS.idleMs - 1);
      expect(peer.kill).not.toHaveBeenCalled();
      expect(peers).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(peer.kill).toHaveBeenCalledTimes(1);
      expect(reader.available).toBe(true);

      const third = reader.warmTable("tasks", 0, 100);
      const next = peers[1];
      if (!next) throw new Error("the read after the idle spell started no process");
      expect(next.sent[0]).toEqual({ type: "open", path: "record.sqlite" });
      next.emit({ type: "ready" });
      await answer(next);
      expect(await third).toBeNull();
      expect(peers).toHaveLength(2);
    } finally {
      await reader.dispose();
    }
    expect(vi.getTimerCount()).toBe(0);
  });
});

// INF-17287's goal: a past window's read "answers on a record the captain's size while the disk is
// busy, or its refusal says what passes, and one slow read no longer ends the other reads waiting".
describe("a read past its limit", () => {
  it("is refused with what passes, and the window's search waiting behind it is answered", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { reader, peers } = readerOverPeers();
    try {
      const week = { since: AT - 7 * 86_400_000, until: AT };
      const review = reader.windowUsage({ ...week, taskIds: ["audit"], totals: true });
      const refused = expect(review).rejects.toThrow(/over 10 seconds.*A shorter window passes/);
      const search = reader.closed({ text: "release notes", recentFrom: AT, limit: 50 });
      peers[0]?.emit({ type: "ready" });
      await vi.advanceTimersByTimeAsync(RECORD_READER_TIMEOUTS.answerMs);
      await refused;
      expect(peers[0]?.kill).toHaveBeenCalledTimes(1);

      peers[1]?.emit({ type: "ready" });
      await vi.advanceTimersByTimeAsync(0);
      const [read] = lastBatch(peers[1]);
      expect(read?.request).toMatchObject({ kind: "closed", input: { text: "release notes" } });
      peers[1]?.emit({
        type: "answer",
        id: read?.id ?? -1,
        answer: { ids: ["INF-9443"], matches: {} },
      });
      expect(await search).toEqual({ ids: ["INF-9443"], matches: {} });
    } finally {
      await reader.dispose();
    }
  });

  // The rule, for every order of events up to the bound: when a read passes its limit or its process
  // stops, only what that process was reading is refused, and every other read still gets its own
  // answer, in the order they were asked.
  it("ends only itself, in every order of 10 searches, answers, limits and stops", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let cases = 0;
    const explore = async (order: readonly Event[]): Promise<void> => {
      const next = await play(order, order.length === EVENTS);
      if (order.length === EVENTS) cases++;
      else for (const event of next) await explore([...order, event]);
    };
    await explore([]);
    expect(cases).toBeGreaterThan(4_000);
  });
});

// INF-20929's approved plan, part wrapped-steps: a slow step is refused alone, a start goes between
// two steps, the home keeps why as a typed fact, and one log line says so without the read's contents.
describe("Usage's Wrapped numbers through the record process", () => {
  it("let another read go between two steps, and a step past its limit is refused alone, with its reason", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(AT);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { reader, peers } = readerOverPeers();
    const db = freshDatabase();
    const engine = new RecordReadEngine(db);
    const usage = usageReads(
      new UsageStore(db),
      { view: () => ({ models: [], byName: [] }) },
      reader,
    );
    /** Answers what the newest process is reading from the record itself, and says what that was. */
    const answerNext = async (): Promise<string[]> => {
      const reads = lastBatch(peers.at(-1));
      for (const answer of engine.batch(reads)) peers.at(-1)?.emit(answer);
      await vi.advanceTimersByTimeAsync(0);
      return reads.map(({ request }) => request.kind);
    };
    // Any read not Wrapped's: this fork's starts make none (`expiring-allowance-goes-first`).
    const other = () => reader.savedWork(0, 1);
    try {
      const slow = expect(usage.wrapped({ period: "year" })).rejects.toThrow(
        "did not answer in time",
      );
      peers[0]?.emit({ type: "ready" });
      await vi.advanceTimersByTimeAsync(0);
      const between = other();
      expect(await answerNext()).toEqual(["usageWrapped"]);
      expect(await answerNext()).toEqual(["savedWork"]);
      await between;

      const waiting = other();
      await vi.advanceTimersByTimeAsync(RECORD_READER_TIMEOUTS.answerMs);
      await slow;
      expect(usage.wrappedRefusal({ period: "year" })).toEqual({ reason: "slow" });
      expect(usage.wrappedRefusal({ period: "30d" })).toEqual({ reason: null });
      expect(warned.mock.calls).toEqual([["[record reader] refused usageWrapped (slow)"]]);
      peers[1]?.emit({ type: "ready" });
      await vi.advanceTimersByTimeAsync(0);
      expect(await answerNext()).toEqual(["savedWork"]);
      await waiting;

      const again = usage.wrapped({ period: "year" });
      await vi.advanceTimersByTimeAsync(0);
      let steps = 0;
      while (lastBatch(peers[1]).length && steps < 6) {
        expect(await answerNext()).toEqual(["usageWrapped"]);
        steps++;
      }
      expect((await again).query).toEqual({ period: "year" });
      expect(usage.wrappedRefusal({ period: "year" })).toEqual({ reason: null });
    } finally {
      await reader.dispose();
      db.close();
    }
  });

  it.each([
    ["stopped", "the process ends while it reads", (peer: Peer) => peer.exit()],
    [
      "failed",
      "the read meets an error",
      (peer: Peer) =>
        peer.emit({ type: "error", id: lastBatch(peer)[0]?.id ?? -1, message: "disk I/O error" }),
    ],
  ] as const)("say %s when %s", async (reason, _when, happen) => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { reader, peers } = readerOverPeers();
    try {
      const refused = expect(
        reader.wrappedStep({ part: "merged", from: null }),
      ).rejects.toMatchObject({ reason });
      peers[0]?.emit({ type: "ready" });
      await vi.waitFor(() => expect(lastBatch(peers[0])).toHaveLength(1));
      happen(peers[0] as Peer);
      await refused;
      expect(warned.mock.calls).toEqual([[`[record reader] refused usageWrapped (${reason})`]]);
    } finally {
      await reader.dispose();
    }
  });

  it.each([
    [
      "it says the record did not open",
      (peer: Peer) => peer.emit({ type: "failed", message: "SQLITE_CANTOPEN" }),
    ],
    ["it ends before it opened", (peer: Peer) => peer.exit()],
  ] as const)("say unopened when the process starts and %s", async (_when, happen) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { reader, peers } = readerOverPeers();
    try {
      const refused = expect(
        reader.wrappedStep({ part: "merged", from: null }),
      ).rejects.toMatchObject({ reason: "unopened" });
      happen(peers[0] as Peer);
      await refused;
    } finally {
      await reader.dispose();
    }
  });
});

const EVENTS = 10;
type Event = "search" | "open" | "answer" | "limit" | "stop";

/** Plays one order of events on a fresh reader, checks every read after each, and answers which may come next. */
async function play(order: readonly Event[], drain: boolean): Promise<Event[]> {
  const { reader, peers } = readerOverPeers();
  const settled = new Map<string, string>();
  const expected = new Map<string, string>();
  const asked: string[] = [];
  let batches = 0;
  let reading: { id: number; name: string }[] = [];

  const ask = () => {
    const name = `search ${asked.length}`;
    asked.push(name);
    const read = reader.closed({ text: name, recentFrom: AT, limit: 1 });
    read.then(
      (answer) => settled.set(name, `${settled.get(name) ?? ""}answered ${answer.ids.join()}`),
      () => settled.set(name, `${settled.get(name) ?? ""}refused`),
    );
  };
  const happen = async (event: Event) => {
    const peer = peers.at(-1);
    if (event === "search") ask();
    if (event === "open") peer?.emit({ type: "ready" });
    for (const { id, name } of event === "answer" ? reading : [])
      peer?.emit({ type: "answer", id, answer: { ids: [name], matches: {} } });
    if (event === "limit") vi.advanceTimersByTime(RECORD_READER_TIMEOUTS.answerMs);
    if (event === "stop") peer?.exit();
    if (event === "answer" || event === "limit" || event === "stop") {
      for (const { name } of reading)
        expected.set(name, event === "answer" ? `answered ${name}` : "refused");
      reading = [];
    }
    vi.advanceTimersByTime(0);
    for (let tick = 0; tick < 4; tick++) await null;
    const sent = peers.flatMap((each) => each.sent.filter((message) => message.type === "batch"));
    for (const batch of sent.slice(batches)) {
      if (reading.length) throw new Error(`${order}: sent a read while another ran`);
      reading = batch.reads.map(({ id, request }) => ({ id, name: nameOf(request) }));
      const first = asked.find((name) => !expected.has(name));
      if (reading.length !== 1 || reading[0]?.name !== first)
        throw new Error(`${order}: sent ${JSON.stringify(reading)} before ${first}`);
    }
    batches = sent.length;
    if (JSON.stringify([...settled].sort()) !== JSON.stringify([...expected].sort()))
      throw new Error(
        `${order}: at ${event}, reads settled as ${JSON.stringify([...settled])}, not ${JSON.stringify([...expected])}`,
      );
  };
  const opening = () => {
    const peer = peers.at(-1);
    return peer !== undefined && !peer.ended && !peer.opened;
  };
  try {
    for (const event of order) await happen(event);
    while (drain && (opening() || reading.length)) await happen(opening() ? "open" : "answer");
    if (drain && settled.size !== asked.length)
      throw new Error(`${order}: ${asked.length - settled.size} reads never settled`);
    return [
      "search",
      ...(opening() ? (["open"] as const) : []),
      ...(reading.length ? (["answer", "limit", "stop"] as const) : []),
    ];
  } finally {
    await reader.dispose();
  }
}

function nameOf(request: RecordRead): string {
  if (request.kind === "closed") return request.input.text;
  throw new Error(`unexpected ${request.kind} read`);
}

function readerOverPeers(): { reader: RecordReader; peers: Peer[] } {
  const peers: Peer[] = [];
  const spawn = () => {
    const peer = new Peer();
    peers.push(peer);
    return peer;
  };
  return { reader: new RecordReader({ spawn }, "record.sqlite"), peers };
}

function lastBatch(peer: Peer | undefined): { id: number; request: RecordRead }[] {
  const batch = peer?.sent.findLast((message) => message.type === "batch");
  return batch?.type === "batch" ? batch.reads : [];
}
