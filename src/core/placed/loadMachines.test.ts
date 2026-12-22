import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ResourceObservation } from "@shared/resources";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type LoadJournalEntry, LoadLine } from "./loadLine";
import { type ProcessReading, processesFromPs } from "./processResources";
import type { MachineMemory } from "./resourceSampler";

// INF-662: a heavy run's measured peak counts the simulators its task booted during
// the run, which run under the system's launchd_sim outside the run's group, so the
// peak no longer reads far below the run's real memory (SCR-887 measured INF-598's
// phone check at 7.1 GB while about 22 GB came free when it ended).
// Fixture: a live Mac ps reading taken while a phone check ran: its run's group
// 91803 (born 00:08:04), two booted simulators' launchd_sim 42720 and 42740 (born
// 00:26:02) with three programs each, and two other declared runs' groups, 12742
// (born 00:23:33, before the simulators) and 99338 (born 00:30:59, after them).

const rows: ProcessReading[] =
  processesFromPs(
    readFileSync(
      join(__dirname, "../../../tests/fixtures/heavy-runs/phone-check-simulators.ps.txt"),
      "utf8",
    ),
  ) ?? [];
const TASK = "13e4b11c";
const PHONE_CHECK = 91803;
const BEFORE_SIMULATORS = 12742;
const AFTER_SIMULATORS = 99338;
const SIMULATORS = [42720, 42740];
const gib = 1024 ** 3;
const reading: ResourceObservation = {
  epoch: "0b6f3c1e-8a2d-4e57-9c41-7d2e5f8a1b63",
  sequence: 1,
  status: "sampled",
  sampleMs: 2000,
  cpu: { logicalCpus: 14, idleFraction: 9.5 / 14 },
  memory: {
    totalBytes: 64 * gib,
    freeBytes: 30 * gib,
    availableBytes: 30 * gib,
    memoryPressure: "normal",
  },
};

/** Each simulator program, tied to the task, holding its recorded resident memory. */
const machines: MachineMemory = new Map(
  rows.flatMap((row) => {
    const machine = SIMULATORS.includes(row.pid) ? row.pid : row.parent;
    return SIMULATORS.includes(machine)
      ? [[row.pid, { machine, taskId: TASK, bytes: row.residentBytes }] as const]
      : [];
  }),
);
const sum = (of: Iterable<number>) => [...of].reduce((total, bytes) => total + bytes, 0);
const groupBytes = (group: number) =>
  sum(rows.filter((row) => row.group === group).map((row) => row.residentBytes));
const simulatorBytes = sum([...machines.values()].map(({ bytes }) => bytes));

const lines: LoadLine[] = [];
afterEach(() => {
  for (const line of lines.splice(0)) line.dispose();
});

/** A line holding `groups` as the task's running runs, read once with the simulators, then ended. */
async function peaks(groups: number[]): Promise<Map<number, number | undefined>> {
  const dir = scratchDir("load-machines-");
  let table = rows;
  const line = new LoadLine({
    stateFile: join(dir, "holds.json"),
    now: () => 0,
    wallClock: () => 0,
    processes: async () => table,
    groupExists: (pid) => table.some((row) => row.group === pid),
    stopGroup: () => {},
  });
  lines.push(line);
  line.observe(reading, table);
  const ids = new Map<string, number>();
  for (const pid of groups) {
    const run = await line.forTask(TASK).claim({ pid, demand: { cpu: 1, memoryBytes: gib } });
    if (run.state !== "running" || !run.id) throw new Error(`run ${pid} starts at its claim`);
    ids.set(run.id, pid);
  }
  line.observe(reading, table, undefined, undefined, undefined, machines);
  table = rows.filter((row) => !groups.includes(row.group));
  line.observe(reading, table);
  const journal = readFileSync(join(dir, "journal.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((text) => JSON.parse(text) as LoadJournalEntry);
  return new Map(
    journal.flatMap((entry) => {
      const pid = entry.event === "release" && entry.hold ? ids.get(entry.hold) : undefined;
      return pid === undefined ? [] : [[pid, entry.peakBytes] as const];
    }),
  );
}

describe("a run's peak counts the simulators its task started during it", () => {
  it("adds the simulators booted during the phone check to its peak", async () => {
    expect(simulatorBytes).toBeGreaterThan(0);
    expect((await peaks([PHONE_CHECK])).get(PHONE_CHECK)).toBe(
      groupBytes(PHONE_CHECK) + simulatorBytes,
    );
  });

  it("leaves out simulators that were already running when the run started", async () => {
    expect((await peaks([AFTER_SIMULATORS])).get(AFTER_SIMULATORS)).toBe(
      groupBytes(AFTER_SIMULATORS),
    );
  });

  it("counts the simulators for neither of two runs that both started before them", async () => {
    const both = await peaks([PHONE_CHECK, BEFORE_SIMULATORS]);
    expect(both.get(PHONE_CHECK)).toBe(groupBytes(PHONE_CHECK));
    expect(both.get(BEFORE_SIMULATORS)).toBe(groupBytes(BEFORE_SIMULATORS));
  });
});
