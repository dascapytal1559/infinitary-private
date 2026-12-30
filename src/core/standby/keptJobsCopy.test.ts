import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STANDBY_HELLO_ORDER, type StandbyOrderChannel, type StandbyView } from "@shared/standby";
import { expect, it, onTestFinished, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openDatabase } from "../storage/db";
import { keptJobsAt, readKeptJobs } from "../tasks/keptJobs";
import { STANDBY_COPY, STANDBY_DIR, StandbyKeeper } from "./keeper";
import { StandbyStream } from "./stream";

/**
 * A watch may name a write a second or more late, and that word wakes a copy
 * whose lost wake a test is to catch. So no watch here names anything: each
 * change reaches a copy through `rescan` and `flush`.
 */
vi.mock("node:fs", async (load) => {
  const { EventEmitter } = await import("node:events");
  return {
    ...(await load<typeof import("node:fs")>()),
    watch: () => Object.assign(new EventEmitter(), { close: () => {}, unref: () => {} }),
  };
});

/**
 * Kept running lists every kept job under the computer it runs on, after a
 * takeover too: a copy carries the record of kept jobs, which the takeover
 * names under the old home's way back (docs/leftover-programs.md, "A
 * takeover").
 */
function homeWithCopy(speaksKeptJobs: () => boolean) {
  const userData = scratchDir("infinitary-kept-copy-home-");
  const workDir = scratchDir("infinitary-kept-copy-there-");
  const db = openDatabase(userData);
  onTestFinished(() => {
    db.close();
  });
  const task = join(userData, "crewmates", "t1");
  mkdirSync(task, { recursive: true });
  writeFileSync(join(task, "transcript.jsonl"), '{"line":1}\n');
  const jobs = keptJobsAt(join(userData, "crewmates"));
  const keep = (id: string, label: string) =>
    jobs.record(
      [
        {
          id: "s1",
          label,
          check: "true",
          remove: "true",
          folder: join(userData, "kept", `${id}-s1`),
          account: "someone",
        },
      ],
      { computer: null, task: id, key: id.toUpperCase() },
    );
  keep("t1", "nightly photo backup");

  const keeper = new StandbyKeeper({ workDir, log: () => {} });
  let views: StandbyView[] = [];
  let inReach = true;
  let hellos = 0;
  let answersHeld = Promise.resolve();
  const reach: ((deviceId: string) => void)[] = [];
  const stream = new StandbyStream({
    userData,
    claudeDir: null,
    stagingDir: join(scratchDir("infinitary-kept-copy-staging-"), "standby-stream"),
    pagesDatabases: () => [{ path: "firstmate.db", connection: () => db }],
    // As over the connection: the order and its answer cross as JSON.
    ask: async (_deviceId, channel, args) => {
      if (channel === STANDBY_HELLO_ORDER) hellos += 1;
      const answer = await keeper.answer(
        channel as StandbyOrderChannel,
        JSON.parse(JSON.stringify(args)),
      );
      await answersHeld;
      return JSON.parse(JSON.stringify(answer));
    },
    inReach: () => inReach,
    speaksCopy: () => true,
    speaksPacks: () => true,
    speaksKeptJobs: () => speaksKeptJobs(),
    onReach: (listener) => {
      reach.push(listener);
      return () => {};
    },
    emit: (next) => {
      views = next;
    },
    log: () => {},
    watchApart: false,
  });
  onTestFinished(() => stream.dispose());
  const copy = join(workDir, STANDBY_DIR, STANDBY_COPY);
  const holds = (...path: string[]) => existsSync(join(copy, ...path));
  const copiedLabels = () =>
    holds("kept", "jobs.json")
      ? readKeptJobs(join(copy, "kept", "jobs.json")).map((job) => job.label)
      : [];
  const inSync = () =>
    vi.waitFor(() => expect(views[0]?.state).toBe("in-sync"), { timeout: 8_000 });
  const setReach = (now: boolean) => {
    inReach = now;
    for (const listener of reach) listener("mac-mini");
  };
  /** The computer goes out of reach and comes back, so its copy says hello again. */
  const comesBack = async () => {
    setReach(false);
    await vi.waitFor(() => expect(views[0]?.state).not.toBe("in-sync"), { timeout: 8_000 });
    setReach(true);
    await inSync();
  };
  return {
    stream,
    userData,
    task,
    keep,
    holds,
    copiedLabels,
    inSync,
    comesBack,
    setReach,
    state: () => views[0]?.state,
    hellos: () => hellos,
    /** The computer takes each order from now on, and its answers wait until the returned release. */
    holdAnswers: () => {
      let release = () => {};
      answersHeld = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}

it("carries the record of kept jobs in a copy, in its full copy and as it changes", async () => {
  const { stream, task, keep, holds, copiedLabels, inSync } = homeWithCopy(() => true);
  stream.start();
  stream.name("mac-mini", true);
  await inSync();
  expect(holds("crewmates", "t1", "transcript.jsonl")).toBe(true);
  expect(copiedLabels()).toEqual(["nightly photo backup"]);

  keep("t2", "weekly sync");
  writeFileSync(join(task, "card.html"), "<p>after the keep</p>");
  await stream.rescan();
  stream.flush();
  await vi.waitFor(() => expect(holds("crewmates", "t1", "card.html")).toBe(true), {
    timeout: 8_000,
  });
  await vi.waitFor(() => expect(copiedLabels()).toEqual(["nightly photo backup", "weekly sync"]), {
    timeout: 8_000,
  });
}, 20_000);

it("keeps the record of kept jobs off a copy on a computer from before, until it lists the change", async () => {
  let speaks = false;
  const { stream, task, keep, holds, inSync, copiedLabels, comesBack } = homeWithCopy(() => speaks);
  stream.start();
  stream.name("mac-mini", true);
  await inSync();
  expect(holds("crewmates", "t1", "transcript.jsonl")).toBe(true);
  expect(holds("kept", "jobs.json")).toBe(false);

  keep("t2", "weekly sync");
  writeFileSync(join(task, "card.html"), "<p>after the keep</p>");
  await stream.rescan();
  stream.flush();
  await vi.waitFor(() => expect(holds("crewmates", "t1", "card.html")).toBe(true), {
    timeout: 8_000,
  });
  expect(holds("kept", "jobs.json")).toBe(false);

  // Updated, it lists the change at its next hello, and its copy takes the record then.
  speaks = true;
  await comesBack();
  await vi.waitFor(() => expect(copiedLabels()).toEqual(["nightly photo backup", "weekly sync"]), {
    timeout: 8_000,
  });
}, 30_000);

// Intent: INF-1126's approved plan keeps a call's sound on the first mate's own computer.
it("keeps the sound of the person's calls off a copy, in its full copy and as calls go on", async () => {
  const { stream, userData, task, holds, inSync } = homeWithCopy(() => true);
  const calls = join(userData, "calls");
  mkdirSync(calls);
  writeFileSync(join(calls, "0b7e6a52-3c1d-4f7e-9a80-5d2f1c9e4b36.wav"), "RIFF");
  stream.start();
  stream.name("mac-mini", true);
  await inSync();
  expect(holds("crewmates", "t1", "transcript.jsonl")).toBe(true);
  expect(holds("calls")).toBe(false);

  writeFileSync(join(calls, "5c1f0d1e-8a43-4b7b-9f0e-2f1f6f0f7a10.wav"), "RIFF");
  writeFileSync(join(task, "card.html"), "<p>after the call</p>");
  await stream.rescan();
  stream.flush();
  await vi.waitFor(() => expect(holds("crewmates", "t1", "card.html")).toBe(true), {
    timeout: 8_000,
  });
  expect(holds("calls")).toBe(false);
}, 20_000);

// Intent: the fix of a copy that went on reading in sync when its computer left while the home waited for its last answer.
it.each([
  { when: "is still away once the answer lands", backBeforeAnswer: false },
  { when: "is back before the answer lands", backBeforeAnswer: true },
])(
  "says hello again to a copy whose computer left mid-answer and $when",
  async ({ backBeforeAnswer }) => {
    const { stream, task, holds, inSync, setReach, state, hellos, holdAnswers } = homeWithCopy(
      () => true,
    );
    stream.start();
    stream.name("mac-mini", true);
    await inSync();
    expect(hellos()).toBe(1);

    const release = holdAnswers();
    writeFileSync(join(task, "card.html"), "<p>the last change</p>");
    await stream.rescan();
    stream.flush();
    await vi.waitFor(() => expect(holds("crewmates", "t1", "card.html")).toBe(true), {
      timeout: 8_000,
    });
    setReach(false);
    if (backBeforeAnswer) setReach(true);
    release();
    if (!backBeforeAnswer) {
      await vi.waitFor(() => expect(state()).toBe("away"), { timeout: 8_000 });
      expect(hellos()).toBe(1);
      setReach(true);
    }
    await vi.waitFor(() => expect(hellos()).toBe(2), { timeout: 8_000 });
    await inSync();
  },
  30_000,
);
