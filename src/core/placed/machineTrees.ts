import type { MachineShare } from "@shared/resources";
import { addProgram, type MemorySize } from "./heldMemory";
import type { MachineHolding } from "./machineTies";
import type { ProcessReading } from "./processResources";

/**
 * Each program in a machine's tree and the machine program it belongs to
 * (docs/helper.md, "A task's machines"). A booted iOS or iPadOS simulator's
 * memory sits in the hundreds of programs its `launchd_sim` starts, not in
 * `launchd_sim` itself, so a tie that named only the launcher would leave the
 * simulator counted as no task's. A machine another owner holds is left out,
 * since it is not that tie's; one an owner that ties it holds, such as an
 * emulator started from its task's shell, is kept, so it is still named. A
 * program joins a machine only when it has no owner or the machine's, and a
 * walk stops at a program another owner holds, since that tree is not the
 * machine's.
 */
export function machineMembers(
  rows: readonly ProcessReading[],
  owners: ReadonlyMap<number, string>,
  machines: ReadonlyMap<number, readonly string[]>,
): Map<number, number> {
  const listed = new Map<number, string | undefined>();
  for (const [pid, taskIds] of machines) {
    const owner = owners.get(pid);
    if (owner === undefined || taskIds.includes(owner)) listed.set(pid, owner);
  }
  const members = new Map([...listed.keys()].map((pid) => [pid, pid] as const));
  if (listed.size === 0) return members;
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  for (const row of rows) {
    if (members.has(row.pid)) continue;
    const own = owners.get(row.pid);
    const seen = new Set<number>([row.pid]);
    let parent = byPid.get(row.parent);
    while (parent && parent.pid > 1 && !seen.has(parent.pid)) {
      seen.add(parent.pid);
      if (listed.has(parent.pid)) {
        if (own === undefined || own === listed.get(parent.pid)) members.set(row.pid, parent.pid);
        break;
      }
      const above = owners.get(parent.pid);
      if (above !== undefined && above !== own) break;
      parent = byPid.get(parent.parent);
    }
  }
  return members;
}

/**
 * A program the memory reading counts as a task's only through a machine that
 * task alone ties, by its number: the machine program it belongs to, and that
 * task. Programs a task's own tree or folder holds are not here.
 */
export type MachineProgram = { machine: number; taskId: string };

/** Each program's physical footprint from one reading, with the birth it was read at. */
export type Footprints = ReadonlyMap<number, { started: string; bytes: number }>;

/**
 * The memory reading's owners and each tied machine's size: a machine one
 * task ties counts as that task's, with its tree; a shared one stays in
 * everything else, and both are listed by kind and size so a memory warning
 * can name what each task holds and what several share.
 *
 * A booted iOS or iPadOS simulator's hundreds of programs each map the same
 * shared libraries, so their summed resident memory counts those pages once a
 * program, several times what the simulator holds. Given a footprint reading,
 * each program in a simulator's tree counts its physical footprint instead,
 * in its machine's size, in `memory` for the task shares and in `programs`
 * for the heavy-run line, so all three agree; one that reading did not list
 * at its birth, born since, counts nothing until the next.
 */
export function machineHoldings(
  rows: readonly ProcessReading[],
  owners: ReadonlyMap<number, string>,
  holdings: readonly MachineHolding[],
  footprints?: Footprints,
): {
  owners: Map<number, string>;
  machines: MachineShare[];
  /** Each program counted as a task's only through a machine, with the memory it holds. */
  programs: Map<number, MachineProgram & { bytes: number }>;
  /** Each program whose memory is not its resident memory: a simulator's, by footprint. */
  memory: Map<number, number>;
} {
  const members = machineMembers(
    rows,
    owners,
    new Map(holdings.map((holding) => [holding.pid, holding.taskIds])),
  );
  const byMachine = new Map(holdings.map((holding) => [holding.pid, holding]));
  const widened = new Map(owners);
  const programs = new Map<number, MachineProgram & { bytes: number }>();
  const memory = new Map<number, number>();
  const sizes = new Map<number, MemorySize & { processCount: number }>();
  for (const row of rows) {
    const machine = members.get(row.pid);
    const holding = machine === undefined ? undefined : byMachine.get(machine);
    if (!holding || machine === undefined) continue;
    let bytes = row.residentBytes;
    if (footprints && holding.kind === "ios-simulator") {
      const footprint = footprints.get(row.pid);
      bytes = footprint?.started === row.started ? footprint.bytes : 0;
      memory.set(row.pid, bytes);
    }
    const [taskId, ...others] = holding.taskIds;
    if (taskId && others.length === 0 && !owners.has(row.pid)) {
      widened.set(row.pid, taskId);
      programs.set(row.pid, { machine, taskId, bytes });
    }
    const size = sizes.get(machine) ?? { processCount: 0, residentBytes: 0 };
    size.processCount++;
    addProgram(size, { ...row, residentBytes: bytes });
    sizes.set(machine, size);
  }
  const machines = holdings.flatMap(({ pid, kind, name, taskIds }) => {
    const size = sizes.get(pid);
    return size ? [{ kind, ...(name ? { name } : {}), taskIds, ...size }] : [];
  });
  return { owners: widened, machines, programs, memory };
}
