import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import simulator from "../../../tests/fixtures/memory-warnings/booted-simulator-footprint.json";
import * as platform from "../platform";
import { taskStopsCommand } from "../tasks/taskStops";
import { footprintsFromTop } from "./machinePrograms";
import type { ProcessPass, ProcessReading } from "./processResources";
import { FOOTPRINT_READ_MS, type MachineMemory, ResourceSampler } from "./resourceSampler";

// INF-662: a heavy run's peak counts the simulators its task started during it. A
// booted simulator's hundreds of programs each map the same shared libraries, so
// their summed resident memory counts those pages once a program: the fixture's
// iPhone read 24.9 GiB summed resident memory and 11.9 GiB summed footprint, and an
// idle iPhone 17 freed about 7 to 8.5 GiB at shutdown. Counted by resident memory, a
// phone check with two simulators would read more than the Mac's 64 GiB.

const rows: ProcessReading[] = (simulator.rows as [number, number, number, string][]).map(
  ([pid, parent, kb]) => ({
    pid,
    parent,
    group: pid,
    started: "Wed Dec 23 00:35:06 2026",
    bornMs: 1_797_946_506_000,
    cpuMs: 0,
    residentBytes: kb * 1024,
  }),
);
/** top's own listing of the same moment: a header, then each program's MEM as top wrote it. */
const top = [
  "Processes: 1679 total, 5 running, 1674 sleeping, 9874 threads",
  "",
  "PID    MEM",
  ...(simulator.rows as [number, number, number, string][]).map(
    ([pid, , , mem]) => `${pid}  ${mem}`,
  ),
].join("\n");
/** The fixture's MEM column summed by hand: 11.89 GiB. */
const FOOTPRINT_BYTES = 12_769_205_248;
/** The fixture's resident KB column summed by hand, times 1024: 24.85 GiB. */
const RESIDENT_BYTES = 26_683_129_856;
const TASK = "13e4b11c";

let dir: string | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

/**
 * Reads the fixture's moment once for each footprint answer, `FOOTPRINT_READ_MS`
 * apart, with the simulator tied to `TASK` by its registered stop. A `null`
 * answer is what `readFootprints` gives when top fails or times out.
 */
async function readTiedSimulator(
  answers: (Map<number, number> | null)[] = [footprintsFromTop(top)],
) {
  // Off the Mac's disk pause scan, which reads the real computer.
  vi.spyOn(platform, "hostPlatform").mockReturnValue("linux");
  dir = mkdtempSync(join(tmpdir(), "inf-machine-footprint-"));
  const root = join(dir, TASK);
  taskStopsCommand(root, () => 1_797_946_000_000).add({
    label: "Delete the phone check's iphone simulator",
    command: `xcrun simctl shutdown ${simulator.udid}; xcrun simctl delete ${simulator.udid}`,
  });
  const pass = (began: number): ProcessPass => ({
    rows,
    began,
    ended: began + 50,
    beganWall: 1_797_946_600_000 + began,
    folders: new Map(),
    names: new Map(),
  });
  let clock = 0;
  let reads = 0;
  let handed: MachineMemory | undefined;
  let footprintReads = 0;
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
    footprints: async () => answers[footprintReads++] ?? null,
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
  let observation = await sampler.read();
  for (let read = 1; read < answers.length; read++) {
    clock += FOOTPRINT_READ_MS;
    observation = await sampler.read();
  }
  sampler.dispose();
  return { observation, handed, footprintReads };
}

describe("the memory reading hands the line a simulator's programs by their footprint", () => {
  it("counts the programs of a simulator the task's stop names by their physical footprint", async () => {
    const { handed } = await readTiedSimulator();
    const programs = [...(handed?.values() ?? [])];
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
    const { observation } = await readTiedSimulator();
    if (observation.status !== "sampled" || observation.processes?.status !== "sampled")
      throw new Error("the fixture's moment is a sampled reading");
    expect(observation.processes.tasks).toEqual([
      expect.objectContaining({
        taskId: TASK,
        processCount: simulator.rows.length,
        residentBytes: FOOTPRINT_BYTES,
      }),
    ]);
    expect(observation.processes.machines).toEqual([
      {
        kind: "ios-simulator",
        name: simulator.udid,
        taskIds: [TASK],
        processCount: simulator.rows.length,
        residentBytes: FOOTPRINT_BYTES,
      },
    ]);
  });
});

// INF-702: when top failed or timed out, the reading stamped an empty footprint
// reading, so every program of a booted simulator counted nothing for the next
// 10 seconds, and top times out most under the memory pressure the count is for.
describe("a failed footprint read still counts a booted simulator", () => {
  it("counts the simulator by resident memory when no footprint read has succeeded", async () => {
    const { observation, handed, footprintReads } = await readTiedSimulator([null]);
    expect(footprintReads).toBe(1);
    if (observation.status !== "sampled" || observation.processes?.status !== "sampled")
      throw new Error("the fixture's moment is a sampled reading");
    const programs = [...(handed?.values() ?? [])];
    expect(programs.reduce((sum, { bytes }) => sum + bytes, 0)).toBe(RESIDENT_BYTES);
    expect(observation.processes.tasks).toEqual([
      expect.objectContaining({ taskId: TASK, residentBytes: RESIDENT_BYTES }),
    ]);
    expect(observation.processes.machines).toEqual([
      expect.objectContaining({ kind: "ios-simulator", residentBytes: RESIDENT_BYTES }),
    ]);
  });

  it("keeps the last footprint reading when the next read fails", async () => {
    const { observation, handed, footprintReads } = await readTiedSimulator([
      footprintsFromTop(top),
      null,
    ]);
    expect(footprintReads).toBe(2);
    if (observation.status !== "sampled" || observation.processes?.status !== "sampled")
      throw new Error("the fixture's moment is a sampled reading");
    const programs = [...(handed?.values() ?? [])];
    expect(programs.reduce((sum, { bytes }) => sum + bytes, 0)).toBe(FOOTPRINT_BYTES);
    expect(observation.processes.tasks).toEqual([
      expect.objectContaining({ taskId: TASK, residentBytes: FOOTPRINT_BYTES }),
    ]);
    expect(observation.processes.machines).toEqual([
      expect.objectContaining({ kind: "ios-simulator", residentBytes: FOOTPRINT_BYTES }),
    ]);
  });
});
