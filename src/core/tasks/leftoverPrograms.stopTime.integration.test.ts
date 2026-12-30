import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { runKeptJobHere } from "./keptRunning";
import { sweepLeftovers } from "./leftoverPrograms";
import { taskStopsCommand } from "./taskStops";

/**
 * Intent: INF-1317. On Dec 29 a close cut off, after one minute, the stop
 * that deletes a task's rented AWS hosts, and they went on billing. Each
 * case runs a real shell command that ends only when the test lets it, and
 * moves only the time limits' clock.
 */
const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Waits on the real clock, since the limits' own is the one the test moves. */
async function appears(file: string): Promise<void> {
  while (!existsSync(file)) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Its loop also ends with its folder, so a failed case leaves no program running. */
function slowCommand() {
  const root = scratchDir("infinitary-stop-time-");
  const started = join(root, "started");
  const release = join(root, "release");
  return {
    root,
    command: `touch '${started}'; while [ -e '${started}' ] && [ ! -e '${release}' ]; do sleep 0.05; done`,
    started: () => appears(started),
    release: () => writeFileSync(release, ""),
  };
}

/** A close whose one stop has started and ends only when let. */
async function closing() {
  const slow = slowCommand();
  const taskFolder = join(slow.root, "task");
  taskStopsCommand(taskFolder, Date.now).add({
    label: "The rented AWS hosts",
    command: slow.command,
  });
  const report = sweepLeftovers({ taskFolder, folders: [] });
  await slow.started();
  return { ...slow, report };
}

describe("how long a command of a task may run", () => {
  it("lets a stop that needs nine minutes finish at the close", async () => {
    const close = await closing();
    await vi.advanceTimersByTimeAsync(9 * MINUTE);
    close.release();
    expect((await close.report).stops).toEqual([{ label: "The rented AWS hosts", outcome: "ran" }]);
  });

  it("ends a stop still running after ten minutes and says it did not finish", async () => {
    const close = await closing();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect((await close.report).stops).toEqual([
      { label: "The rented AWS hosts", outcome: "timed-out" },
    ]);
  });

  it("still ends a kept job's check after one minute, for the person waiting on it", async () => {
    const slow = slowCommand();
    const folder = join(slow.root, "kept", "task-1-s1");
    mkdirSync(folder, { recursive: true });
    const checked = runKeptJobHere(
      [join(slow.root, "kept")],
      [{ action: "check", label: "Nightly backup", command: slow.command, folder }],
    );
    await slow.started();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(await checked).toEqual({ outcome: "timed-out" });
  });
});
