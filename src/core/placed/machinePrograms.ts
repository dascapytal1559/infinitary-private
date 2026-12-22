import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { RESOURCE_READ_TIMEOUT_MS } from "@shared/resourceReadTimeout";
import { hostEnv } from "../hostEnv";
import { hostPlatform } from "../platform";
import { procOpenFiles, readLsof } from "./openFiles";

const exec = promisify(execFile);

/**
 * The programs that run a guest system, by their program name as the system
 * lists it, and the files each holds open (docs/helper.md, "A task's
 * machines"). A Mac lists a name cut at 31 characters, and Linux at 15, so
 * each is matched from its start. Apple's container tool runs each container
 * as one Virtualization machine beside one runtime program; tart, Lima and UTM
 * run theirs through the same Virtualization service or through QEMU, as the
 * Android emulator does; each booted iOS or iPadOS simulator runs under its own
 * `launchd_sim`.
 */
export const MACHINE_PROGRAMS: readonly string[] = [
  "com.apple.Virtualization.VirtualMachine",
  "container-runtime-linux",
  "qemu-system-",
  "vfkit",
  "krunkit",
  "firecracker",
  "cloud-hypervisor",
  "launchd_sim",
];

/** Linux lists a program's name cut at 15 characters. */
const LINUX_NAME_LENGTH = 15;

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whether a program name as the system lists it, cut short or not, is one of `programs`. */
export function isMachineProgram(
  name: string,
  programs: readonly string[] = MACHINE_PROGRAMS,
): boolean {
  return programs.some(
    (program) =>
      name.startsWith(program) || (name.length >= LINUX_NAME_LENGTH && program.startsWith(name)),
  );
}

/** Each listed program's files from lsof's `-F pn` listing; only paths are kept. */
export function machineFilesFromLsof(text: string): Map<number, string[]> {
  const files = new Map<number, string[]>();
  let pid = 0;
  for (const line of text.split("\n")) {
    const value = line.slice(1);
    if (line[0] === "p") {
      pid = Number(value);
      if (Number.isSafeInteger(pid) && pid > 0) files.set(pid, []);
    } else if (line[0] === "n" && value.startsWith("/") && pid > 0) files.get(pid)?.push(value);
  }
  return files;
}

/**
 * This user's machine programs and their open files, or null when they could
 * not be read. On Linux the program names come from the process table's own
 * pass (`names`), and only those programs' open files are read.
 */
export async function readMachinePrograms(
  names?: ReadonlyMap<number, string>,
  programs: readonly string[] = MACHINE_PROGRAMS,
): Promise<Map<number, string[]> | null> {
  const platform = hostPlatform();
  if (platform === "darwin") {
    const uid = process.getuid?.();
    const pattern = `/^(${programs.map((program) => escapeRegex(program.slice(0, 31))).join("|")})/`;
    const listed = await readLsof(
      ["-a", ...(uid === undefined ? [] : ["-u", String(uid)]), "-c", pattern, "-F", "pn"],
      { timeoutMs: RESOURCE_READ_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
    );
    // lsof exits 1 with nothing listed when no program matched.
    return listed === null ? new Map() : machineFilesFromLsof(listed);
  }
  if (platform === "linux") {
    if (!names) return null;
    const machines = [...names].filter(([, name]) => isMachineProgram(name, programs));
    return new Map(
      await Promise.all(
        machines.map(async ([pid]) => [pid, await procOpenFiles(pid)] as [number, string[]]),
      ),
    );
  }
  // Windows runs WSL 2's distributions in one machine they all share, and
  // Hyper-V's machines in worker programs of the system account, whose files
  // this user cannot list.
  return null;
}

const FOOTPRINT_UNITS: Readonly<Record<string, number>> = {
  B: 1,
  K: 1024,
  M: 1024 ** 2,
  G: 1024 ** 3,
  T: 1024 ** 4,
};

/**
 * Each program's physical footprint in bytes from `top -l 1 -stats pid,mem`,
 * whose MEM column is that footprint (what Activity Monitor shows), written
 * such as `2448K`, `29M` or `1.2G`, with a trailing `+` or `-` for a change
 * since top's last sample. A line that is no program's row is skipped.
 */
export function footprintsFromTop(text: string): Map<number, number> {
  const footprints = new Map<number, number>();
  for (const line of text.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+(?:\.\d+)?)([BKMGT])[+-]?\s*$/.exec(line);
    const unit = match?.[3] ? FOOTPRINT_UNITS[match[3]] : undefined;
    if (!match || unit === undefined) continue;
    footprints.set(Number(match[1]), Math.round(Number(match[2]) * unit));
  }
  return footprints;
}

/**
 * Every program's physical footprint on a Mac, or null when it could not be
 * read or elsewhere. A booted simulator's hundreds of programs each map the
 * same shared libraries, so their summed resident memory counts those pages
 * once a program: one idle iPhone 17 read 32 GiB summed resident memory and
 * 11.2 GiB summed footprint, and about 7 to 8.5 GiB came free when it shut
 * down (INF-662). top reads every program, about 0.6 seconds of processor
 * time a call.
 */
export async function readFootprints(): Promise<Map<number, number> | null> {
  if (hostPlatform() !== "darwin") return null;
  try {
    const { stdout } = await exec("/usr/bin/top", ["-l", "1", "-s", "0", "-stats", "pid,mem"], {
      env: hostEnv({ LC_ALL: "C" }),
      encoding: "utf8",
      timeout: RESOURCE_READ_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    });
    const footprints = footprintsFromTop(stdout);
    return footprints.size ? footprints : null;
  } catch {
    return null;
  }
}
