import type { MacMemoryPressure } from "@shared/resources";
import type { AppDatabase } from "./db";
import { prepared } from "./statements";

/** How long a minute's row is kept: a week, at most 10,080 rows a computer. */
export const COMPUTER_READINGS_KEPT_MS = 7 * 24 * 60 * 60_000;

/** Ranked so the worst of two levels is the larger number, and SQL keeps it with MAX. */
export const PRESSURE_RANK: Record<MacMemoryPressure, number> = {
  normal: 0,
  warning: 1,
  critical: 2,
};

/**
 * This fork's own table (FORK.md, "A week of each computer's readings"):
 * one row per computer per minute holding a reading, folded from the shared
 * resource feed's readings by `ComputerReadings`, its one writer, and
 * published as `v_computer_readings_v1`. It is made outside `MIGRATIONS`,
 * as the knowledge store's `direction_words` is, so upstream's next
 * migration number stays upstream's (docs/upstream-sync.md, "Database
 * migration slot collisions); an older build leaves it unread.
 *
 * The row keeps sums, not means, so two writes of one minute, as after a
 * restart inside it, merge exactly. `computer_id` is `''` for the home,
 * because a primary key's null never conflicts; the view writes it as null.
 * `memory_readings` counts the readings that carried a memory-used figure,
 * which a reading may lack.
 */
// i18n-exempt: SQL, never shown to a person
export const COMPUTER_READINGS_TABLE = `
  CREATE TABLE IF NOT EXISTS computer_readings (
    minute INTEGER NOT NULL,
    computer_id TEXT NOT NULL,
    computer_label TEXT NOT NULL,
    readings INTEGER NOT NULL,
    cpu_busy_sum REAL NOT NULL,
    cpu_busy_max REAL NOT NULL,
    logical_cpus INTEGER NOT NULL,
    memory_readings INTEGER NOT NULL,
    memory_used_sum INTEGER NOT NULL,
    memory_used_max INTEGER,
    memory_total INTEGER,
    memory_pressure_worst INTEGER,
    PRIMARY KEY (minute, computer_id)
  ) WITHOUT ROWID;
`;

export function createComputerReadingsTable(db: AppDatabase): void {
  db.exec(COMPUTER_READINGS_TABLE);
}

/** One computer's minute as `ComputerReadings` folded it, times in epoch milliseconds. */
export type ComputerMinute = {
  /** The minute's start on this home's clock. */
  minute: number;
  /** Null for this home. */
  computerId: string | null;
  label: string;
  readings: number;
  /** Busy share is 1 minus a reading's idle fraction, from 0 to 1. */
  cpuBusySum: number;
  cpuBusyMax: number;
  logicalCpus: number;
  memoryReadings: number;
  memoryUsedSum: number;
  memoryUsedMax: number | undefined;
  memoryTotal: number | undefined;
  pressureWorst: MacMemoryPressure | undefined;
};

// i18n-exempt: SQL, never shown to a person
const KEEP = `INSERT INTO computer_readings (minute, computer_id, computer_label, readings,
    cpu_busy_sum, cpu_busy_max, logical_cpus, memory_readings, memory_used_sum,
    memory_used_max, memory_total, memory_pressure_worst)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (minute, computer_id) DO UPDATE SET
    computer_label = excluded.computer_label,
    readings = readings + excluded.readings,
    cpu_busy_sum = cpu_busy_sum + excluded.cpu_busy_sum,
    cpu_busy_max = MAX(cpu_busy_max, excluded.cpu_busy_max),
    logical_cpus = excluded.logical_cpus,
    memory_readings = memory_readings + excluded.memory_readings,
    memory_used_sum = memory_used_sum + excluded.memory_used_sum,
    memory_used_max = NULLIF(MAX(COALESCE(memory_used_max, -1), COALESCE(excluded.memory_used_max, -1)), -1),
    memory_total = COALESCE(excluded.memory_total, memory_total),
    memory_pressure_worst = NULLIF(MAX(COALESCE(memory_pressure_worst, -1), COALESCE(excluded.memory_pressure_worst, -1)), -1)`;

/** Writes the minutes in one transaction and drops every row older than a week before `now`. */
export function keepComputerMinutes(
  db: AppDatabase,
  minutes: readonly ComputerMinute[],
  now: number,
): void {
  const keep = prepared(db, KEEP);
  // i18n-exempt: SQL, never shown to a person
  const prune = prepared(db, "DELETE FROM computer_readings WHERE minute <= ?");
  db.transaction(() => {
    for (const row of minutes)
      keep.run(
        row.minute,
        row.computerId ?? "",
        row.label,
        row.readings,
        row.cpuBusySum,
        row.cpuBusyMax,
        row.logicalCpus,
        row.memoryReadings,
        row.memoryUsedSum,
        row.memoryUsedMax ?? null,
        row.memoryTotal ?? null,
        row.pressureWorst === undefined ? null : PRESSURE_RANK[row.pressureWorst],
      );
    prune.run(now - COMPUTER_READINGS_KEPT_MS);
  })();
}
