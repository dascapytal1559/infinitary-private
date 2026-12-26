// @vitest-environment node
import { mkdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import * as platform from "../platform";
import { DiskBrake } from "./diskBrake";
import type { DiskPauses } from "./diskPauses";
import * as openFiles from "./openFiles";
import * as processResources from "./processResources";

const MIB = 1024 ** 2;
const SHELL = 4_000_000;
const WRITER = 4_000_001;
const birth = "Sat Dec 26 18:23:00 2026";

type Lost = {
  /** Scans whose process table could not be read. */
  table?: (tick: number) => boolean;
  /** Scans whose listing of open files could not be read. */
  listing?: (tick: number) => boolean;
  /** Scans whose second listing, taken just before a pause, could not be read. */
  second?: (tick: number) => boolean;
  /** Scans whose last process table, read as the pause is made, could not be read. */
  atSignal?: (tick: number) => boolean;
  /** Scans whose free space could not be read on any volume. */
  space?: (tick: number) => boolean;
  /** Scans whose free space could not be read on the log's volume alone. */
  volume?: (tick: number) => boolean;
  /** Scans whose free-space reading named the log's volume under two mounts. */
  remount?: (tick: number) => boolean;
  /** Scans whose last free-space reading, taken as the pause is made, had no answer. */
  spaceAtSignal?: (tick: number) => boolean;
};

/**
 * Scans 15 seconds apart over one real log that gains 1 MiB a scan while free
 * space falls below the floor, with stand-in system readings. The writer's
 * task shell is gone after scan 1, the first that reads the programs, and the
 * writer works outside the task's folders, so only what that scan remembered
 * still names its task.
 * Answers the scan that paused it.
 */
async function pausedAt(lost: Lost): Promise<number | undefined> {
  // As lsof names a file: by its real path.
  const dir = realpathSync(scratchDir("infinitary-disk-lost-reading-"));
  const temp = join(dir, "temp");
  mkdirSync(temp, { recursive: true });
  const log = join(temp, "build.log");
  writeFileSync(log, "");
  const { dev, ino } = statSync(log, { bigint: true });

  const shell = { pid: SHELL, parent: 1, group: SHELL, started: birth, residentBytes: 0 };
  const writer = { pid: WRITER, parent: SHELL, group: SHELL, started: birth, residentBytes: 0 };
  const orphan = { ...writer, parent: 1, group: WRITER };

  let tick = 0;
  let listings = 0;
  vi.spyOn(platform, "hostPlatform").mockReturnValue("darwin");
  vi.spyOn(openFiles, "readLsof").mockImplementation(async () => {
    const second = ++listings > 1;
    if ((second ? lost.second : lost.listing)?.(tick)) return null;
    // `lsof -F0pcftasnDi` as a Mac writes it: NUL after each field, a newline after each set.
    return `p${WRITER}\0cnode\0\nf12\0aw\0tREG\0D0x${dev.toString(16)}\0s${statSync(log).size}\0i${ino}\0n${log}\0\n`;
  });
  vi.spyOn(processResources, "readProcesses").mockImplementation(async () =>
    lost.atSignal?.(tick) ? null : [orphan],
  );

  let paused: number | undefined;
  const pauses = {
    reconcile: () => {},
    needsReconcile: () => false,
    pause: async (
      { pid, started }: { pid: number; started: string },
      still: (pid: number, started: string) => Promise<boolean>,
    ) => {
      if (!(await still(pid, started))) return false;
      paused = tick;
      return true;
    },
  } as unknown as DiskPauses;
  const volume = (freeBytes: number, device = dev, mountIdentity = "work-volume") => ({
    device,
    mountIdentity,
    volumeIdentity: "0".repeat(64),
    freeBytes,
    totalBytes: 64 * MIB,
    location: { kind: "app-data" as const },
  });
  // As the volume reader answers: a volume it could not read is left out.
  const space = () => {
    const other = volume((40 - tick) * MIB, dev + 1n, "other-volume");
    if (lost.space?.(tick)) return { incomplete: true, volumes: [] };
    if (lost.volume?.(tick)) return { incomplete: true, volumes: [other] };
    const work = volume((40 - tick) * MIB);
    if (lost.remount?.(tick))
      return { incomplete: false, volumes: [work, { ...work, mountIdentity: "remount" }, other] };
    return { incomplete: false, volumes: [work, other] };
  };
  const brake = new DiskBrake({
    tasks: () => [{ taskId: "build-task", root: dir, temp, evidence: join(dir, "evidence") }],
    pauses,
    readStopVolume: async () => (lost.spaceAtSignal?.(tick) ? undefined : volume(MIB)),
  });
  const attribution = new processResources.ProcessAttribution();
  // As the app's sampler answers: a table it could not read is an empty one.
  const source = async () => {
    const processes = lost.table?.(tick) ? [] : tick <= 1 ? [shell, writer] : [orphan];
    const roots = new Map(tick <= 1 ? [[SHELL, "build-task"]] : []);
    return { processes, owners: attribution.owners(processes, roots) };
  };

  try {
    for (; tick <= 20 && paused === undefined; tick++) {
      writeFileSync(log, Buffer.alloc(MIB, 48), { flag: "a" });
      listings = 0;
      await brake.sample(tick * 15_000, space(), source);
    }
    return paused;
  } finally {
    vi.restoreAllMocks();
  }
}

const at =
  (...ticks: number[]) =>
  (tick: number) =>
    ticks.includes(tick);

// This fork's ask (FORK.md, the disk brake's row): one failed reading of the open files, the
// process table or a volume's free space no longer makes the disk brake forget which program
// was filling the disk, and no program is paused on a failed reading.
// The brake pauses on a Mac only, and these stand-ins use a Mac's paths.
describe.skipIf(process.platform === "win32")("a disk brake reading that fails", () => {
  // Two minutes of growth after the first fall, which scan 1 sees.
  it.each<[string, Lost]>([
    ["no reading", {}],
    ["one listing of open files", { listing: at(5) }],
    ["one process table", { table: at(5) }],
    ["every ninth listing of open files", { listing: (tick) => tick % 9 === 5 }],
    ["one reading of free space", { space: at(5) }],
    ["one reading of the log's volume alone", { volume: at(5) }],
  ])("costs no time when %s is lost", async (_, lost) => {
    expect(await pausedAt(lost)).toBe(9);
  });

  it.each<[string, Lost, number]>([
    // The first point after the gap is scan 7.
    ["two listings lost in a row", { listing: at(5, 6) }, 15],
    // Scan 7 is the first free space to compare with, so the first point is scan 8.
    ["two readings of free space lost in a row", { space: at(5, 6) }, 16],
    ["two readings of the log's volume alone lost in a row", { volume: at(5, 6) }, 16],
    ["a reading of free space, then a listing, lost", { space: at(5), listing: at(6) }, 15],
    ["a reading that names its volume under two mounts", { remount: at(5) }, 15],
  ])("starts the two minutes again after %s", async (_, lost, scan) => {
    expect(await pausedAt(lost)).toBe(scan);
  });

  it.each<[string, Lost]>([
    ["the scan's listing", { listing: at(9) }],
    ["the scan's process table", { table: at(9) }],
    ["the listing taken just before the pause", { second: at(9) }],
    ["the process table read as the pause is made", { atSignal: at(9) }],
    ["the scan's free space", { space: at(9) }],
    ["the free space read as the pause is made", { spaceAtSignal: at(9) }],
  ])("pauses nothing on the scan that loses %s, and pauses on the next", async (_, lost) => {
    expect(await pausedAt(lost)).toBe(10);
  });
});
