import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import simulator from "../../../tests/fixtures/memory-warnings/booted-simulator-footprint.json";
import * as platform from "../platform";
import { taskStopsCommand } from "../tasks/taskStops";
import type { ProcessPass, ProcessReading } from "./processResources";
import { type MachineMemory, ResourceSampler } from "./resourceSampler";

// INF-662: a heavy run's peak counts the simulators its task started during it. A
// booted simulator's hundreds of programs each map the same shared libraries, so
// their summed resident memory counts those pages once a program: the fixture's
// iPhone read 24.9 GiB summed resident memory and 11.9 GiB summed footprint, and an
// idle iPhone 17 freed about 7 to 8.5 GiB at shutdown. Counted by resident memory, a
// phone check with two simulators would read more than the Mac's 64 GiB.

/** The fixture's MEM column is the kernel's physical footprint, as top writes it. */
const UNIT: Record<string, number> = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 };
const rows: ProcessReading[] = (simulator.rows as [number, number, number, string][]).map(
  ([pid, parent, kb, mem]) => ({
    pid,
    parent,
    group: pid,
    started: "Wed Dec 23 00:35:06 2026",
    bornMs: 1_797_946_506_000,
    cpuMs: 0,
    residentBytes: kb * 1024,
    footprintBytes: Number(mem.slice(0, -1)) * (UNIT[mem.slice(-1)] ?? Number.NaN),
  }),
);
/** The fixture's MEM column summed by hand: 11.89 GiB. */
const FOOTPRINT_BYTES = 12_769_205_248;
/** `FOOTPRINT_BYTES` with launchd_sim's 27M swapped for its 15968 resident KB. */
const LAUNCHER_UNREAD_BYTES = 12_757_244_928;
const TASK = "13e4b11c";

let dir: string | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

/** Reads the fixture's moment with the simulator tied to `TASK` by its registered stop. */
async function readTiedSimulator(table: ProcessReading[] = rows) {
  // Off the Mac's disk pause scan, which reads the real computer.
  vi.spyOn(platform, "hostPlatform").mockReturnValue("linux");
  dir = mkdtempSync(join(tmpdir(), "inf-machine-footprint-"));
  const root = join(dir, TASK);
  taskStopsCommand(root, () => 1_797_946_000_000).add({
    label: "Delete the phone check's iphone simulator",
    command: `xcrun simctl shutdown ${simulator.udid}; xcrun simctl delete ${simulator.udid}`,
  });
  const pass = (began: number): ProcessPass => ({
    rows: table,
    began,
    ended: began + 50,
    beganWall: 1_797_946_600_000 + began,
    folders: new Map(),
    names: new Map(),
  });
  let clock = 0;
  let reads = 0;
  let handed: MachineMemory | undefined;
  const sampler = new ResourceSampler({
    memory: () => ({ totalBytes: 64 * 1024 ** 3, freeBytes: 20 * 1024 ** 3, availableBytes: 0 }),
    cpus: () => [
      {
        model: "Recorded CPU",
        speed: 0,
        times: { user: ++reads, nice: 0, sys: 1, idle: 1, irq: 0 },
      },
    ],
    processes: async () => pass(clock),
    machines: async () => new Map([[simulator.launcher, simulator.files]]),
    disk: {
      roots: [],
      tasks: () => [
        { taskId: TASK, root, temp: join(root, "temp"), evidence: join(root, "evidence") },
      ],
      discovery: async (paths) => new Map(paths.map((path) => [path, null])),
    },
    now: () => clock,
    wait: async (ms) => {
      clock += ms;
    },
    observed: (_observation, _processes, _started, _window, _cpuWindow, machines) => {
      handed = machines;
    },
  });
  const observation = await sampler.read();
  sampler.dispose();
  if (observation.status !== "sampled" || observation.processes?.status !== "sampled")
    throw new Error("the fixture's moment is a sampled reading");
  const programs = [...(handed?.values() ?? [])];
  return { processes: observation.processes, programs };
}

describe("the memory reading hands the line a simulator's programs by their footprint", () => {
  it("counts the programs of a simulator the task's stop names by their physical footprint", async () => {
    const { programs } = await readTiedSimulator();
    expect(programs).toHaveLength(simulator.rows.length);
    expect(
      programs.every(({ machine, taskId }) => machine === simulator.launcher && taskId === TASK),
    ).toBe(true);
    expect(programs.reduce((sum, { bytes }) => sum + bytes, 0)).toBe(FOOTPRINT_BYTES);
  });
});

// INF-669: a memory warning's machine sizes and the task record's Use row read the
// same simulator at its summed resident memory, 24.9 GiB here, so a warning named a
// phone check's simulator at about twice what the fixture's footprint says it holds.
describe("a memory warning counts a simulator's programs by their footprint", () => {
  it("gives the tying task's Use and the simulator's size as its programs' footprint", async () => {
    const { processes } = await readTiedSimulator();
    const size = { residentBytes: FOOTPRINT_BYTES, heldBytes: FOOTPRINT_BYTES };
    expect(processes.tasks).toEqual([
      expect.objectContaining({ taskId: TASK, processCount: simulator.rows.length, ...size }),
    ]);
    expect(processes.machines).toEqual([
      {
        kind: "ios-simulator",
        name: simulator.udid,
        taskIds: [TASK],
        processCount: simulator.rows.length,
        ...size,
      },
    ]);
  });
});

// INF-1036, the captain's "Use upstream's reading and keep counting a run's
// simulators": a program the kernel does not describe counts its resident memory.
describe("a simulator program with no footprint still counts", () => {
  it("counts that program by its resident memory and the others by footprint", async () => {
    const { processes, programs } = await readTiedSimulator(
      rows.map((row) =>
        row.pid === simulator.launcher ? { ...row, footprintBytes: undefined } : row,
      ),
    );
    expect(programs.reduce((sum, { bytes }) => sum + bytes, 0)).toBe(LAUNCHER_UNREAD_BYTES);
    expect(processes.machines).toEqual([
      expect.objectContaining({
        residentBytes: LAUNCHER_UNREAD_BYTES,
        heldBytes: LAUNCHER_UNREAD_BYTES,
      }),
    ]);
  });
});
