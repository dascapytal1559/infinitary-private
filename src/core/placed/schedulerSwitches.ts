import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

/** Beside the home's own line files (`holds.json`), in its `load` folder. */
export const SCHEDULER_FILE = "scheduler.json";

/** The first mate's own computer, which has no device id on its own list. */
export const SCHEDULER_HOME = "home";

const schedulerFileSchema = z.strictObject({
  version: z.literal(1),
  /** Each computer whose switch is set, by device id or `SCHEDULER_HOME`. */
  on: z.record(z.string().min(1), z.boolean()),
  /**
   * Computers that ran work before this version, whose line this home has not
   * read yet: each keeps its line on until its first answer decides.
   */
  undecided: z.array(z.string().min(1)),
});
type SchedulerFile = z.infer<typeof schedulerFileSchema>;

/**
 * The switches a new home reads once the first mate moved or a copy took
 * over (docs/heavy-runs.md, "When the scheduler is off"), as names are
 * handed over (`handedOver` in `../devices/pairingNames.ts`): the new home's
 * entry's switch becomes its own, and the old home's own goes to the entry
 * the old home keeps on the list, when there is one. A switch still waiting
 * for its first answer keeps waiting under its new name.
 */
export function switchesHandedOver(
  file: SchedulerFile,
  newHomeId: string,
  oldHomeId: string | undefined,
): SchedulerFile {
  const { [SCHEDULER_HOME]: oldOwn, ...on } = file.on;
  const waits = (id: string) => file.undecided.includes(id);
  const undecided = file.undecided.filter((id) => id !== SCHEDULER_HOME && id !== oldHomeId);
  if (oldHomeId !== undefined) {
    delete on[oldHomeId];
    if (oldOwn !== undefined) on[oldHomeId] = oldOwn;
    if (waits(SCHEDULER_HOME)) undecided.push(oldHomeId);
  }
  // The new home's entry stays, as names keep theirs, so a move taken back finds that computer's switch.
  const own = file.on[newHomeId];
  if (own !== undefined) on[SCHEDULER_HOME] = own;
  if (waits(newHomeId)) undecided.push(SCHEDULER_HOME);
  return { version: 1, on, undecided };
}

/**
 * Hands over the switches in the file at `path`, on a record a copy lays out
 * to take over (`TakeOverHere`). A missing file stays missing, and one that
 * cannot be read is left as it is, as the home that wrote it would.
 */
export async function handSwitchesOver(
  path: string,
  newHomeId: string,
  oldHomeId: string | undefined,
): Promise<void> {
  let read: SchedulerFile;
  try {
    read = schedulerFileSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return;
  }
  await writeWhole(path, switchesHandedOver(read, newHomeId, oldHomeId));
}

async function writeWhole(path: string, file: SchedulerFile): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  await writeFile(temp, `${JSON.stringify(file, null, 2)}\n`);
  await rename(temp, path);
}

/**
 * The System resource scheduler switch of each computer that runs work
 * (docs/heavy-runs.md, "When the scheduler is off"), kept on the first mate's
 * computer and set only by the captain's click. Off when never set.
 *
 * The update rule (the captain's off-unless-busy answer): the first open
 * without the file is this version's first, so the home's own switch stays on,
 * recorded, when its line holds a run then, and every computer that already
 * ran work keeps its line until the first line answer this home hears from it
 * decides the same way. A fresh install has no runs and no computers, so
 * everything reads off. A home handed a switch that still waits, by a move or
 * a takeover (`switchesHandedOver`), decides it at its next open by its own
 * line, as at the update.
 *
 * Every change holds in memory at once, so the line reads it on its next
 * claim; the file follows through `written`, one write at a time, each
 * writing the latest switches.
 */
export class SchedulerSwitches {
  private writing: Promise<void> = Promise.resolve();

  private constructor(
    private readonly path: string,
    private file: SchedulerFile,
    /** That could not be read: every line stays on, nothing is written and nothing turns. */
    private readonly unreadable: boolean,
  ) {}

  static async open(options: {
    path: string;
    /** Whether the home's own line holds a run or a kept restart place, read at this open. */
    homeBusy: () => boolean;
    /** The computers on the list that run work, read at this open. */
    computers: () => string[];
  }): Promise<SchedulerSwitches> {
    let read: SchedulerFile | undefined;
    let unreadable = false;
    try {
      read = schedulerFileSchema.parse(JSON.parse(await readFile(options.path, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") unreadable = true;
    }
    if (read) {
      const switches = new SchedulerSwitches(options.path, read, false);
      if (switches.undecided(SCHEDULER_HOME)) {
        switches.heard(SCHEDULER_HOME, options.homeBusy());
        await switches.written().catch(() => undefined);
      }
      return switches;
    }
    const switches = new SchedulerSwitches(
      options.path,
      {
        version: 1,
        on: options.homeBusy() ? { [SCHEDULER_HOME]: true } : {},
        undecided: [...new Set(options.computers())],
      },
      unreadable,
    );
    if (!unreadable) {
      switches.save();
      // `save` logs a failed write; the switches still hold in memory, and the next open decides again.
      await switches.written().catch(() => undefined);
    }
    return switches;
  }

  /** Whether the computer's line is on: `null` is the first mate's own computer. */
  isOn(computerId: string | null): boolean {
    const id = computerId ?? SCHEDULER_HOME;
    if (this.unreadable || this.file.undecided.includes(id)) return true;
    return this.file.on[id] === true;
  }

  /** Whether the computer's switch is still waiting for its first line answer (update rule). */
  undecided(computerId: string): boolean {
    return !this.unreadable && this.file.undecided.includes(computerId);
  }

  /**
   * The first line answer from a computer that ran work before this version:
   * its switch stays on, recorded, when that line lists a run, and reads off
   * otherwise. Later answers change nothing.
   */
  heard(computerId: string, holdsRun: boolean): boolean {
    if (!this.undecided(computerId)) return false;
    const on = { ...this.file.on };
    if (holdsRun) on[computerId] = true;
    this.file = {
      ...this.file,
      on,
      undecided: this.file.undecided.filter((id) => id !== computerId),
    };
    this.save();
    return true;
  }

  /**
   * The captain's click, settled once the file holds it; false when the file
   * could not be read, so nothing turns. A failed write puts the switch back
   * as it was, unless a later change came first, and rejects.
   */
  async set(computerId: string | null, on: boolean): Promise<boolean> {
    if (this.unreadable) return false;
    const id = computerId ?? SCHEDULER_HOME;
    const before = this.file;
    const next = {
      ...before,
      on: { ...before.on, [id]: on },
      undecided: before.undecided.filter((each) => each !== id),
    };
    this.file = next;
    this.save();
    try {
      await this.written();
    } catch (error) {
      if (this.file === next) this.file = before;
      throw error;
    }
    return true;
  }

  /**
   * Before the record crosses in a move (`switchesHandedOver`): the
   * destination's switch becomes the home's own and the home's own goes to
   * the entry it adds for itself, settled once the file holds it.
   */
  async handOver(destinationId: string, movedId: string): Promise<void> {
    if (this.unreadable) return;
    this.file = switchesHandedOver(this.file, destinationId, movedId);
    this.save();
    await this.written();
  }

  /** A move that did not finish: the home's own switch comes back from the entry it took back. */
  takeBack(movedId: string): void {
    if (this.unreadable) return;
    const { [movedId]: own, [SCHEDULER_HOME]: _handed, ...on } = this.file.on;
    const undecided = this.file.undecided.filter((id) => id !== SCHEDULER_HOME && id !== movedId);
    if (this.file.undecided.includes(movedId)) undecided.push(SCHEDULER_HOME);
    this.file = {
      version: 1,
      on: own === undefined ? on : { ...on, [SCHEDULER_HOME]: own },
      undecided,
    };
    this.save();
  }

  /**
   * Whether a task on the computer gets the load command. A computer older than
   * the switch never hears it and keeps its line, so it gets the command only
   * while its switch is on; one that hears it gets the command for cancel either way.
   */
  grantsLoad(computerId: string, hearsSwitch: boolean): boolean {
    return hearsSwitch || this.isOn(computerId);
  }

  canTurn(): boolean {
    return !this.unreadable;
  }

  /** Settles once the file holds every change made so far; rejects when that write failed. */
  written(): Promise<void> {
    return this.writing;
  }

  private save(): void {
    // A failed write was already answered to the one who awaited it; the next one writes the whole file again.
    this.writing = this.writing.catch(() => undefined).then(() => writeWhole(this.path, this.file));
    this.writing.catch((error) =>
      console.warn("[load] the System resource scheduler's file was not written:", error),
    );
  }
}
