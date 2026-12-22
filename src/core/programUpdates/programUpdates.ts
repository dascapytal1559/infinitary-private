import { type DeviceView, deviceLabel, deviceRunsWork, isPhone } from "@shared/devices";
import {
  olderThan,
  PROGRAM_IDS,
  PROGRAM_NAMES,
  PROGRAM_UPDATES_CHANGE,
  type ProgramComputer,
  type ProgramFact,
  type ProgramId,
  type ProgramRow,
  type ProgramRunAnswer,
  type ProgramStep,
  type ProgramUpdateRefusal,
  type ProgramUpdateRequest,
  type ProgramUpdatesView,
  programUpdateOrders,
} from "@shared/programUpdates";
import { DeviceOutOfReachError } from "../connection/connection";
import { contractChange, listsChange } from "../connection/contractChanges";
import type { WorkDevices } from "../placed/workDevices";

const PROGRAM_UPDATES = contractChange(PROGRAM_UPDATES_CHANGE);

/** Facts read this recently are shown as they are; older ones are read again behind the answer. */
export const FACTS_KEPT_MS = 5 * 60 * 1000;
/** A computer that has not answered for its facts in this long is left as it was last read. */
const FACTS_ASK_MS = 30_000;
/** How often an update that waits for a program's sessions to end (Windows) asks again. */
export const IN_USE_RETRY_MS = 60_000;
/** How long a finished update's result stays beside its program. */
export const RESULT_KEPT_MS = 10 * 60 * 1000;

/** The key of the first mate's own computer among the computers' keys. */
const HOME = "";

type Step = {
  step: ProgramStep;
  refused?: ProgramUpdateRefusal;
  output?: string;
  /** When it settled, for `RESULT_KEPT_MS`. */
  at?: number;
};

export type ProgramUpdatesHost = {
  /** This computer's own programs (`LocalPrograms`). */
  local: {
    facts: () => Promise<ProgramFact[]>;
    run: (program: ProgramId, path: string) => Promise<ProgramRunAnswer>;
  };
  homeName: () => string;
  devices: () => DeviceView[];
  work: Pick<WorkDevices, "ask" | "inReach" | "version">;
  /**
   * Runs after a program on the first mate's computer updated and before the
   * update reads as done, so what that program's version decides (a Claude
   * account's "too old") is current by the time a window shows the result.
   */
  updatedHere?: (program: ProgramId) => Promise<void>;
  now?: () => number;
  /** Runs `run` after `ms`, answering how to cancel it. */
  later?: (run: () => void, ms: number) => () => void;
};

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("No answer in time.")), ms);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Whether a program has an update to offer: a newer release, or a copy older than Infinitary drives. */
export function offers(fact: ProgramFact, settledAt?: string): boolean {
  if (!fact.version) return false;
  if (fact.minimum && olderThan(fact.version, fact.minimum)) return true;
  if (!fact.newest || !olderThan(fact.version, fact.newest)) return false;
  // An updater that succeeded and left the version where it was is not offered again for the same release.
  return settledAt !== fact.newest;
}

/**
 * The programs the crew runs on every computer and their updates
 * (docs/devices.md, "Updating the programs the crew runs"): the first
 * mate's own computer reads its own, and each computer that runs work and
 * lists `program-updates` answers its home's orders. Every window and
 * phone reads the same view (`inf:program-updates:status`) and asks the
 * same update (`inf:program-updates:update`).
 */
export class ProgramUpdates {
  private readonly facts = new Map<string, { at: number; programs: ProgramFact[] }>();
  private readonly steps = new Map<string, Step>();
  /** The newest release at which an update ran and left the version unchanged. */
  private readonly settled = new Map<string, string>();
  private readonly retries = new Map<string, () => void>();
  private readonly reading = new Map<string, Promise<void>>();

  constructor(private readonly host: ProgramUpdatesHost) {}

  private now(): number {
    return (this.host.now ?? Date.now)();
  }

  /** The computers that run work, in reach now, beside the first mate's own. */
  private computers(): DeviceView[] {
    return this.host
      .devices()
      .filter(
        (device) =>
          !isPhone(device) && deviceRunsWork(device.kind) && this.host.work.inReach(device.id),
      );
  }

  private answers(deviceId: string): boolean {
    const version = this.host.work.version(deviceId);
    return !!version && listsChange(version.changes, PROGRAM_UPDATES);
  }

  /**
   * What every surface shows. The first read waits for the facts; later
   * reads answer what is known and read again behind it once it is older
   * than `FACTS_KEPT_MS`.
   */
  async status(): Promise<ProgramUpdatesView> {
    const due = this.due();
    if (due.length > 0) {
      const gather = this.gather(due);
      if (due.some((key) => !this.facts.has(key))) await gather;
    }
    return this.view();
  }

  private due(): string[] {
    const now = this.now();
    const keys = [
      HOME,
      ...this.computers()
        .filter((device) => this.answers(device.id))
        .map((device) => device.id),
    ];
    return keys.filter((key) => {
      const kept = this.facts.get(key);
      return !kept || now - kept.at >= FACTS_KEPT_MS;
    });
  }

  /**
   * Reads each computer's facts, joining a read of the same computer already
   * under way. Joined per computer, so a computer that came in reach during
   * another computer's read is read too, not left out of that read's answer.
   */
  private gather(keys: string[]): Promise<void> {
    return Promise.all(
      keys.map((key) => {
        const running = this.reading.get(key);
        if (running) return running;
        const read = this.read(key).finally(() => this.reading.delete(key));
        this.reading.set(key, read);
        return read;
      }),
    ).then(() => {});
  }

  /** Reads one computer's facts; one that does not answer keeps what was last read. */
  private async read(key: string): Promise<void> {
    try {
      const programs =
        key === HOME
          ? await this.host.local.facts()
          : programUpdateOrders["inf:program-update:facts"].response.parse(
              await within(this.host.work.ask(key, "inf:program-update:facts", []), FACTS_ASK_MS),
            ).programs;
      this.facts.set(key, { at: this.now(), programs });
    } catch (caught) {
      console.warn("[program-updates] could not read a computer's programs:", caught);
      const kept = this.facts.get(key);
      this.facts.set(key, { at: this.now(), programs: kept?.programs ?? [] });
    }
  }

  view(): ProgramUpdatesView {
    const computers: ProgramComputer[] = [];
    const home = this.facts.get(HOME);
    if (home) computers.push(this.computer(HOME, this.host.homeName(), home.programs));
    for (const device of this.computers()) {
      if (!this.answers(device.id)) {
        computers.push({
          deviceId: device.id,
          name: deviceLabel(device),
          needsInfinitary: true,
          programs: [],
        });
        continue;
      }
      const kept = this.facts.get(device.id);
      if (kept) computers.push(this.computer(device.id, deviceLabel(device), kept.programs));
    }
    return { computers };
  }

  private computer(key: string, name: string, programs: ProgramFact[]): ProgramComputer {
    const now = this.now();
    const rows = PROGRAM_IDS.flatMap((program): ProgramRow[] => {
      const fact = programs.find((each) => each.program === program);
      if (!fact) return [];
      const id = `${key}\n${program}`;
      let step = this.steps.get(id);
      if (step?.at !== undefined && now - step.at >= RESULT_KEPT_MS) {
        this.steps.delete(id);
        step = undefined;
      }
      return [
        {
          program,
          name: PROGRAM_NAMES[program],
          ...(fact.version ? { version: fact.version } : {}),
          ...(fact.newest ? { newest: fact.newest } : {}),
          ...(fact.minimum ? { minimum: fact.minimum } : {}),
          offered: offers(fact, this.settled.get(id)),
          ...(step
            ? {
                step: step.step,
                ...(step.refused ? { refused: step.refused } : {}),
                ...(step.output ? { output: step.output } : {}),
              }
            : {}),
        },
      ];
    });
    return { deviceId: key === HOME ? null : key, name, programs: rows };
  }

  /**
   * Starts the updates asked for and answers at once with them under way:
   * each named computer's offered programs, or only those it names. A
   * computer too old for the orders is left as it is; its row already says
   * to update Infinitary there first.
   */
  update(request: ProgramUpdateRequest): ProgramUpdatesView {
    for (const asked of request.computers) {
      const key = asked.deviceId ?? HOME;
      if (key !== HOME && !this.answers(key)) continue;
      const kept = this.facts.get(key);
      if (!kept) continue;
      for (const fact of kept.programs) {
        if (asked.programs && !asked.programs.includes(fact.program)) continue;
        const id = `${key}\n${fact.program}`;
        if (!offers(fact, this.settled.get(id))) continue;
        const now = this.steps.get(id)?.step;
        if (now === "updating" || now === "waiting") continue;
        void this.runOne(key, fact);
      }
    }
    return this.view();
  }

  private async runOne(key: string, fact: ProgramFact): Promise<void> {
    const id = `${key}\n${fact.program}`;
    this.retries.get(id)?.();
    this.retries.delete(id);
    if (this.steps.get(id)?.step !== "waiting") this.steps.set(id, { step: "updating" });
    let answer: ProgramRunAnswer;
    try {
      answer =
        key === HOME
          ? await this.host.local.run(fact.program, fact.path)
          : programUpdateOrders["inf:program-update:run"].response.parse(
              await this.host.work.ask(key, "inf:program-update:run", [
                { program: fact.program, path: fact.path },
              ]),
            );
    } catch (caught) {
      console.warn("[program-updates] an update could not be asked:", caught);
      answer = {
        ok: false,
        refused: caught instanceof DeviceOutOfReachError ? "out-of-reach" : "failed",
      };
    }
    if (!answer.ok && answer.refused === "in-use") {
      this.steps.set(id, { step: "waiting", refused: "in-use" });
      const later =
        this.host.later ??
        ((run: () => void, ms: number) => {
          const timer = setTimeout(run, ms);
          timer.unref?.();
          return () => clearTimeout(timer);
        });
      this.retries.set(
        id,
        later(() => {
          this.retries.delete(id);
          void this.runOne(key, fact);
        }, IN_USE_RETRY_MS),
      );
      return;
    }
    const at = this.now();
    if (!answer.ok) {
      this.steps.set(id, {
        step: "failed",
        refused: answer.refused,
        ...(answer.output ? { output: answer.output } : {}),
        at,
      });
      return;
    }
    if (key === HOME)
      await this.host.updatedHere?.(fact.program).catch((caught: unknown) => {
        console.warn("[program-updates] reading again after an update failed:", caught);
      });
    this.steps.set(id, { step: "updated", at });
    const kept = this.facts.get(key);
    if (kept) {
      const programs = kept.programs.map((each) =>
        each.program === fact.program && answer.version
          ? { ...each, version: answer.version }
          : each,
      );
      this.facts.set(key, { at: kept.at, programs });
      const now = programs.find((each) => each.program === fact.program);
      if (now?.version && now.newest && now.version === fact.version)
        this.settled.set(id, now.newest);
    }
  }

  /** Stops every wait for a program's sessions to end. */
  dispose(): void {
    for (const cancel of this.retries.values()) cancel();
    this.retries.clear();
  }
}
