import type { ComputerResourcesView, MacMemoryPressure } from "@shared/resources";
import {
  type ComputerMinute,
  keepComputerMinutes,
  PRESSURE_RANK,
} from "../storage/computerReadingsTable";
import type { AppDatabase } from "../storage/db";

const MINUTE_MS = 60_000;

/**
 * A week of each computer's readings (FORK.md, "A week of each computer's
 * readings"), the one writer of `computer_readings`. It is handed every
 * view the shared resource feed publishes, so it keeps only readings the
 * feed already takes, while crew work goes on or a screen asks: it starts
 * no sampling, and a minute with no reading has no row, never zeros.
 *
 * The feed re-publishes one reading with a newer age, so a reading counts
 * once, by its sampler's stamp. A minute is folded in memory and written
 * once it is over, from one timer set for its end, never inside the feed's
 * push; the timer is set only while readings arrive, so a quiet feed leaves
 * nothing waking.
 */
export class ComputerReadings {
  private readonly open = new Map<string, ComputerMinute>();
  /** Minutes a reading of a later minute closed before their timer fired, written with it. */
  private ended: ComputerMinute[] = [];
  private readonly counted = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(
    private readonly options: {
      db: AppDatabase;
      /** This home's wall clock, which names each row's minute. */
      now?: () => number;
    },
  ) {}

  observe(view: ComputerResourcesView): void {
    if (this.stopped) return;
    const now = this.now();
    const minute = now - (now % MINUTE_MS);
    for (const { computerId, label, reading } of view.computers) {
      if (reading.status !== "fresh") continue;
      const key = computerId ?? "";
      const { observation } = reading;
      const stamp = `${observation.epoch}:${observation.sequence}`;
      if (this.counted.get(key) === stamp) continue;
      this.counted.set(key, stamp);
      let row = this.open.get(key);
      if (row && row.minute !== minute) {
        this.ended.push(row);
        row = undefined;
      }
      row ??= {
        minute,
        computerId,
        label,
        readings: 0,
        cpuBusySum: 0,
        cpuBusyMax: 0,
        logicalCpus: observation.cpu.logicalCpus,
        memoryReadings: 0,
        memoryUsedSum: 0,
        memoryUsedMax: undefined,
        memoryTotal: undefined,
        pressureWorst: undefined,
      };
      const busy = 1 - observation.cpu.idleFraction;
      row.label = label;
      row.readings += 1;
      row.cpuBusySum += busy;
      row.cpuBusyMax = Math.max(row.cpuBusyMax, busy);
      row.logicalCpus = observation.cpu.logicalCpus;
      row.memoryTotal = observation.memory.totalBytes;
      if (reading.memoryUsedBytes !== undefined) {
        row.memoryReadings += 1;
        row.memoryUsedSum += reading.memoryUsedBytes;
        row.memoryUsedMax = Math.max(row.memoryUsedMax ?? 0, reading.memoryUsedBytes);
      }
      row.pressureWorst = worse(row.pressureWorst, observation.memory.memoryPressure);
      this.open.set(key, row);
    }
    if (this.open.size > 0 && !this.timer) {
      this.timer = setTimeout(() => this.closeEnded(), minute + MINUTE_MS - now);
      this.timer.unref?.();
    }
  }

  /** Writes every minute still open, the current one included: the app is stopping. */
  dispose(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.write([...this.ended, ...this.open.values()], this.now());
    this.ended = [];
    this.open.clear();
  }

  private closeEnded(): void {
    this.timer = undefined;
    if (this.stopped) return;
    const now = this.now();
    const minute = now - (now % MINUTE_MS);
    const ended = this.ended;
    this.ended = [];
    for (const [key, row] of this.open) {
      if (row.minute >= minute) continue;
      ended.push(row);
      this.open.delete(key);
    }
    this.write(ended, now);
    // A timer may fire a little early; a minute not yet over waits for its end.
    if (this.open.size > 0) {
      const next = Math.min(...[...this.open.values()].map((row) => row.minute)) + MINUTE_MS;
      this.timer = setTimeout(() => this.closeEnded(), Math.max(next - now, 0));
      this.timer.unref?.();
    }
  }

  private write(rows: ComputerMinute[], now: number): void {
    if (rows.length > 0) keepComputerMinutes(this.options.db, rows, now);
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }
}

function worse(
  a: MacMemoryPressure | undefined,
  b: MacMemoryPressure | undefined,
): MacMemoryPressure | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return PRESSURE_RANK[b] > PRESSURE_RANK[a] ? b : a;
}
