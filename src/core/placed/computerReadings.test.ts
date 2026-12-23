import type { ComputerResourceReading, ComputerResourcesView } from "@shared/resources";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AppDatabase, openInMemoryDatabase } from "../storage/db";
import { ComputerReadings } from "./computerReadings";

// INF-766's plan, approved for the fork with the captain's "reading while
// crew works" pick (INF-771): one row per computer per minute, mean and
// highest, from the readings the shared feed already takes, kept a week.

const GIB = 1024 ** 3;
const MINUTE = 60_000;
/** 7:21 PM on 23 Dec 2026 in Melbourne, on a whole minute. */
const T0 = Date.parse("2026-12-23T08:21:00Z");
const EPOCH = "6f1d2c3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f";

/**
 * A fresh reading as the shared feed hands it on. The figures are ZM4's,
 * read with `top` at five-second steps on 23 Dec: 16 logical processors,
 * 64 GiB installed, 60 to 63 GiB used.
 */
function fresh(
  sequence: number,
  idleFraction: number,
  usedGib: number | undefined,
  memoryPressure?: "normal" | "warning" | "critical",
  epoch = EPOCH,
): ComputerResourceReading {
  return {
    status: "fresh",
    ageMs: 400,
    ...(usedGib === undefined ? {} : { memoryUsedBytes: usedGib * GIB }),
    observation: {
      epoch,
      sequence,
      status: "sampled",
      sampleMs: 2_000,
      cpu: { logicalCpus: 16, idleFraction },
      memory: {
        totalBytes: 64 * GIB,
        freeBytes: 3 * GIB,
        ...(memoryPressure ? { memoryPressure } : {}),
      },
    },
  };
}

function pushed(home: ComputerResourceReading, mini?: ComputerResourceReading) {
  const view: ComputerResourcesView = {
    computers: [
      { computerId: null, label: "ZM4", reading: home },
      ...(mini ? [{ computerId: "device-mini", label: "Das’s Mac mini", reading: mini }] : []),
    ],
  };
  return view;
}

function rows(db: AppDatabase): Record<string, unknown>[] {
  return db
    .prepare("SELECT * FROM v_computer_readings_v1 ORDER BY minute, computer_label")
    .all() as Record<string, unknown>[];
}

/** Moves the fake clock on to `T0 + ms`, firing every timer due on the way. */
function at(ms: number): void {
  vi.advanceTimersByTime(T0 + ms - Date.now());
}

let db: AppDatabase;

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  db = openInMemoryDatabase();
});

afterEach(() => {
  vi.useRealTimers();
  db.close();
});

describe("a week of each computer's readings", () => {
  it("keeps one row per computer per minute with the mean and highest, once the minute is over", () => {
    const readings = new ComputerReadings({ db });
    at(5_000);
    readings.observe(pushed(fresh(1, 0.0832, 60, "normal"), fresh(41, 0.9, 14)));
    // The feed sends the same reading again with a newer age: it counts once.
    readings.observe(pushed(fresh(1, 0.0832, 60, "normal"), fresh(41, 0.9, 14)));
    at(25_000);
    readings.observe(
      pushed(fresh(2, 0.417, 62, "warning"), { status: "unknown", reason: "out-of-reach" }),
    );
    at(45_000);
    readings.observe(pushed(fresh(3, 0.4865, 63, "normal")));
    expect(rows(db)).toEqual([]);

    at(MINUTE);

    expect(rows(db)).toEqual([
      {
        minute: T0,
        computer_id: "device-mini",
        computer_label: "Das’s Mac mini",
        readings: 1,
        cpu_busy_mean: expect.closeTo(0.1, 9),
        cpu_busy_max: expect.closeTo(0.1, 9),
        logical_cpus: 16,
        memory_used_mean: 14 * GIB,
        memory_used_max: 14 * GIB,
        memory_total: 64 * GIB,
        memory_pressure_worst: null,
      },
      {
        minute: T0,
        computer_id: null,
        computer_label: "ZM4",
        readings: 3,
        // Busy is 1 minus idle: 0.9168, 0.583 and 0.5135.
        cpu_busy_mean: expect.closeTo(2.0133 / 3, 9),
        cpu_busy_max: expect.closeTo(0.9168, 9),
        logical_cpus: 16,
        // (60 + 62 + 63) GiB / 3, to the byte.
        memory_used_mean: 66_214_079_147,
        memory_used_max: 63 * GIB,
        memory_total: 64 * GIB,
        memory_pressure_worst: "warning",
      },
    ]);
  });

  it("leaves a minute with no reading out and sets nothing waking once readings stop", () => {
    const readings = new ComputerReadings({ db });
    at(10_000);
    readings.observe(pushed(fresh(1, 0.5, 40)));
    vi.advanceTimersByTime(MINUTE);
    expect(vi.getTimerCount()).toBe(0);

    // Two quiet minutes, then the crew works again.
    at(3 * MINUTE + 10_000);
    readings.observe(pushed(fresh(2, 0.25, 41)));
    vi.advanceTimersByTime(MINUTE);

    expect(rows(db).map((row) => [row.minute, row.readings])).toEqual([
      [T0, 1],
      [T0 + 3 * MINUTE, 1],
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops a row at the first write a week after its minute began", () => {
    const readings = new ComputerReadings({ db });
    const WEEK = 7 * 24 * 60 * MINUTE;
    at(1_000);
    readings.observe(pushed(fresh(1, 0.5, 40)));
    vi.advanceTimersByTime(MINUTE);

    // Written at the end of the week's second-to-last minute: the first stays.
    at(WEEK - 2 * MINUTE + 1_000);
    readings.observe(pushed(fresh(2, 0.5, 40)));
    vi.advanceTimersByTime(MINUTE);
    expect(rows(db).map((row) => row.minute)).toEqual([T0, T0 + WEEK - 2 * MINUTE]);

    // Written a week to the millisecond after the first minute began: it goes.
    at(WEEK - MINUTE + 1_000);
    readings.observe(pushed(fresh(3, 0.5, 40)));
    vi.advanceTimersByTime(MINUTE);
    expect(rows(db).map((row) => row.minute)).toEqual([T0 + WEEK - 2 * MINUTE, T0 + WEEK - MINUTE]);
  });

  it("keeps the minute under way at a stop and adds to it after a restart inside it", () => {
    const before = new ComputerReadings({ db });
    at(10_000);
    before.observe(pushed(fresh(1, 0.2, 60, "critical")));
    before.dispose();
    expect(rows(db).map((row) => row.readings)).toEqual([1]);

    const after = new ComputerReadings({ db });
    at(40_000);
    // A new sampler lifetime numbers its readings from 1 again.
    after.observe(pushed(fresh(1, 0.6, 62, "normal", "0b7c3d2e-9a4f-4e1d-b6c5-7f8e9d0a1b2c")));
    vi.advanceTimersByTime(MINUTE);

    expect(rows(db)).toEqual([
      expect.objectContaining({
        minute: T0,
        readings: 2,
        cpu_busy_mean: expect.closeTo(0.6, 9),
        cpu_busy_max: expect.closeTo(0.8, 9),
        memory_used_mean: 61 * GIB,
        memory_used_max: 62 * GIB,
        memory_pressure_worst: "critical",
      }),
    ]);
  });
});
