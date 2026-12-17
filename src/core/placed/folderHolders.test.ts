/**
 * The folder-holder stop signals a program only once its birth reads equal
 * to the one recorded with it (INF-3504, filed from INF-3457's test-run
 * cleanup; docs/leftover-programs.md, "At the close"). A failed read of the
 * process table proves nothing about who holds the number now, so the
 * program is left as it is and counts as surviving, never as ended.
 */

import { leftoversLine } from "@shared/leftoverPrograms";
import { afterEach, describe, expect, it, vi } from "vitest";
import { endHolder, type FolderHolder, leftoverHolders } from "./folderHolders";
import { type ProcessReading, processesFromPs } from "./processResources";
import type { StartingApps } from "./startingApps";

// INF-2570's Nov 3 leftovers: a VM process holding a closed task's folder.
const HOLDER: FolderHolder = {
  pid: 4242,
  started: "Tue Nov  3 21:25:01 2026",
  name: "qemu-system-aarch64",
};
const LISTED: ProcessReading = {
  pid: HOLDER.pid,
  parent: 1,
  group: HOLDER.pid,
  started: HOLDER.started,
  residentBytes: 2_147_483_648,
};

/** Each process table read in turn; null is a read that failed. */
function tableReads(...reads: (ProcessReading[] | null)[]): () => Promise<ProcessReading[] | null> {
  let next = 0;
  return async () => reads[Math.min(next++, reads.length - 1)] ?? null;
}

function recordSignals(): (string | number | undefined)[] {
  const sent: (string | number | undefined)[] = [];
  vi.spyOn(process, "kill").mockImplementation((_pid, name) => {
    sent.push(name);
    return true;
  });
  return sent;
}

const noWait = async () => {};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ending a folder holder", () => {
  it("sends no end request while the process table cannot be read", async () => {
    const sent = recordSignals();
    const outcome = await endHolder(HOLDER, {
      processes: tableReads(null),
      graceMs: 0,
      wait: noWait,
    });
    expect(sent).toEqual([]);
    expect(outcome.outcome).toBe("survived");
  });

  it("sends no kill once the table stops reading after the end request", async () => {
    const sent = recordSignals();
    // The first read confirms its birth; the program ignores the end request,
    // and every read after it fails.
    const outcome = await endHolder(HOLDER, {
      processes: tableReads([LISTED], null),
      graceMs: 0,
      wait: noWait,
    });
    expect(sent).toEqual(["SIGTERM"]);
    expect(outcome.outcome).toBe("survived");
  });
});

/**
 * The intent: a task's close leaves alone a holder whose starting app predates
 * the task, such as Docker Desktop's VM, and still ends what the task started.
 *
 * The rows are a Mac's `ps` lines around a close that ended Docker's VM: the
 * app (90283), Docker's backend (2301), running since days before, and its VM
 * (3253), which the system runs (parent 1) from after the task began. A crew
 * shell (24053) starts a server of its own (24100).
 */
const rows = processesFromPs(
  [
    "    1     0     1  65:14.11  28400 Mon Dec 14 13:46:18 2026     Ss",
    "90283     1 90283   7:32.12 742240 Thu Dec 17 17:28:05 2026     S",
    "24053 90283 24053   0:00.04   2048 Thu Dec 17 17:54:02 2026     Ss",
    "24100     1 24053   0:01.10  40960 Thu Dec 17 17:55:40 2026     S",
    " 2301     1  2301   0:00.59  99024 Mon Dec 14 13:51:45 2026     S",
    " 3253     1  3253  11:59.91 8683264 Thu Dec 17 18:03:14 2026     Ss",
  ].join("\n"),
) as NonNullable<ReturnType<typeof processesFromPs>>;

const TASK_BEGAN = Date.parse("Thu Dec 17 17:53:00 2026");
const VM = "com.apple.Virtua";

/** macOS's answer for each program: what a crew shell starts inherits the app's own. */
function apps(answers: Record<number, number>): StartingApps {
  const names: Record<number, string> = { 2301: "com.docker.backend", 90283: "Infinitary" };
  return { of: (pid) => answers[pid], name: (pid) => names[pid] ?? "" };
}

function sort(named: [number, string][], answers: Record<number, number>, table = rows) {
  return leftoverHolders(new Map(named), table, {
    appPid: 90283,
    startedAt: TASK_BEGAN,
    apps: apps({ 90283: 90283, ...answers }),
  });
}

const ids = (list: { pid: number }[]) => list.map(({ pid }) => pid);

describe("a holder started for an app older than the task", () => {
  it("is left running, though it began after the task, and the close's line names it", () => {
    const { holders, spared } = sort([[3253, VM]], { 3253: 2301 });
    expect(holders).toEqual([]);
    expect(spared).toEqual([{ pid: 3253, name: VM, app: "com.docker.backend" }]);
    expect(leftoversLine({ stops: [], programs: [], holders: "checked", spared })).toBe(
      "At close: com.apple.Virtua (3253) was left running, as com.docker.backend was running before the task.",
    );
  });

  it("does not spare what the task started, though the app it inherits is older", () => {
    // The server was adopted by the system, so only the inherited app still says who started it.
    const { holders, spared } = sort([[24100, "node"]], { 24100: 90283 });
    expect(ids(holders)).toEqual([24100]);
    expect(spared).toEqual([]);
  });

  it("does not spare them either when the app itself was started for another, as from a terminal", () => {
    const { holders } = sort([[24100, "node"]], { 90283: 2301, 24100: 2301 });
    expect(ids(holders)).toEqual([24100]);
  });

  it("is ended when its app began after the task", () => {
    const restarted = rows.map((row) =>
      row.pid === 2301 ? { ...row, bornMs: Date.parse("Thu Dec 17 18:03:13 2026") } : row,
    );
    expect(ids(sort([[3253, VM]], { 3253: 2301 }, restarted).holders)).toEqual([3253]);
  });

  it("is ended when its app has ended, and when it is its own app", () => {
    const gone = rows.filter((row) => row.pid !== 2301);
    expect(ids(sort([[3253, VM]], { 3253: 2301 }, gone).holders)).toEqual([3253]);
    expect(ids(sort([[3253, VM]], { 3253: 3253 }).holders)).toEqual([3253]);
  });
});
