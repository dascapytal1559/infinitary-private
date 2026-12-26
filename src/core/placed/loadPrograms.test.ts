import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ResourceObservation } from "@shared/resources";
import { afterEach, describe, expect, it } from "vitest";
import { readLoadJournal } from "../../../tests/helpers/loadJournal";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { LoadLine } from "./loadLine";
import { type ProcessReading, processesFromPs } from "./processResources";

// INF-1013: a heavy run that builds with Xcode counts its compilers, which Xcode starts in
// process groups of their own, so a working build is not called idle and its peak is a size
// to declare next time. INF-954's TestFlight build printed 788 MiB while its compiler held
// 4.1 GiB, and was called idle while it compiled.
// Fixture: four live Mac ps readings of one Xcode build, 0, 6, 103 and 233 seconds after it
// started: its run's group 8172, its build service 9376 with the compiler 10654 and that
// compiler's plugin server 10739, each table's programs above the run up to the app, and the
// system's CoreDeviceService. The third also lists a second Xcode build, group 11547, with
// three compiler drivers and the compiler each started.

const [started, launched, compiling, last] = readFileSync(
  join(__dirname, "../../../tests/fixtures/heavy-runs/two-xcode-builds.ps.txt"),
  "utf8",
)
  .split("\n\n")
  .map((table) => processesFromPs(table) ?? []) as [
  ProcessReading[],
  ProcessReading[],
  ProcessReading[],
  ProcessReading[],
];
const BUILD = 8172;
const OTHER_BUILD = 11547;
const kib = 1024;
const gib = 1024 ** 3;
const reading: ResourceObservation = {
  epoch: "2c7d9e04-51ab-4f0e-8a36-90b4d1f7c258",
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

const lines: LoadLine[] = [];
afterEach(() => {
  for (const line of lines.splice(0)) line.dispose();
});

function fixture() {
  const dir = scratchDir("load-programs-");
  let table = started;
  let now = 0;
  const line = new LoadLine({
    stateFile: join(dir, "holds.json"),
    now: () => now,
    wallClock: () => now,
    processes: async () => table,
    groupExists: (pid) => table.some((row) => row.group === pid),
    stopGroup: () => {},
  });
  lines.push(line);
  const observe = (seconds: number, rows: ProcessReading[]) => {
    now = seconds * 1000;
    table = rows;
    line.observe(reading, rows);
  };
  return {
    line,
    observe,
    claim: async (taskId: string, pid: number) => {
      const run = await line.forTask(taskId).claim({ pid, demand: { cpu: 1, memoryBytes: gib } });
      if (run.state !== "running") throw new Error(`run ${pid} starts at its claim`);
    },
    /** Ends every run and reads the peak each task's release entry carries. */
    peaks: async () => {
      observe(
        now / 1000 + 2,
        table.filter((row) => row.group !== BUILD && row.group !== OTHER_BUILD),
      );
      const journal = await readLoadJournal(dir);
      return new Map(
        journal.flatMap((entry) =>
          entry.event === "release" ? [[entry.taskId, entry.peakBytes] as const] : [],
        ),
      );
    },
  };
}

describe("a heavy run that builds with Xcode", () => {
  it("counts the build service and compilers it started in its peak, and nothing above or beside it", async () => {
    const f = fixture();
    f.observe(0, started);
    await f.claim("release", BUILD);
    f.observe(6, launched);
    f.observe(103, compiling);
    f.observe(233, last);
    // The last table's supervisor and xcodebuild, then its build service, compiler and plugin server.
    expect((await f.peaks()).get("release")).toBe(
      (864 + 169_440 + (180_608 + 1_618_848 + 14_352)) * kib,
    );
  });

  it("is not quiet while its compiler works and xcodebuild waits", async () => {
    const f = fixture();
    f.observe(0, started);
    await f.claim("release", BUILD);
    f.observe(6, launched);
    f.observe(103, compiling);
    f.observe(233, last);
    expect(f.line.snapshot().runs).toMatchObject([{ state: "running", quietMs: 0 }]);
  });

  it("counts each of two builds compiling at once with its own compilers alone", async () => {
    const f = fixture();
    f.observe(103, compiling);
    await f.claim("release", BUILD);
    await f.claim("other", OTHER_BUILD);
    f.observe(105, compiling);
    const peaks = await f.peaks();
    expect(peaks.get("release")).toBe((1_616 + 188_544 + (345_536 + 390_128 + 15_952)) * kib);
    expect(peaks.get("other")).toBe(
      (1_584 + 205_760 + (35_040 + 34_976 + 35_136) + (95_536 + 46_768 + 5_072)) * kib,
    );
  });
});
