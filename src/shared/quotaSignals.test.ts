import { describe, expect, it } from "vitest";
import { formatDurationShort } from "./durationWords";
import type { QuotaProviderView, QuotaWindowView } from "./quota";
import {
  bandOf,
  CREW_NEAR_FLOOR_PERCENT,
  classifyProviderWindows,
  compareBandRank,
  expiryWeightForDays,
  providerScopes,
  scopeSignals,
  spendBand,
  windowSignals,
} from "./quotaSignals";

/**
 * Constructed readings with round numbers, so every expected value below
 * can be worked out by hand from the formulas in quotaSignals.ts.
 * At NOW the five-hour window has 3h of 5h left (60% of its clock) and the
 * weekly windows have 1.75 of 7 days left (25% of their clock).
 */
const NOW = Date.parse("2026-10-14T12:00:00.000Z");

const claudeFiveHour: QuotaWindowView = {
  id: "five_hour",
  label: "session",
  percentRemaining: 90,
  resetsAtMs: Date.parse("2026-10-14T15:00:00.000Z"),
  windowSeconds: 18_000,
};
const claudeSevenDay: QuotaWindowView = {
  id: "seven_day",
  label: "weekly",
  percentRemaining: 40,
  resetsAtMs: Date.parse("2026-10-16T06:00:00.000Z"),
  windowSeconds: 604_800,
};
const claudeFable: QuotaWindowView = {
  id: "model:fable",
  label: "Fable week",
  percentRemaining: 42,
  resetsAtMs: Date.parse("2026-10-16T06:00:00.000Z"),
  windowSeconds: 604_800,
};

describe("windowSignals", () => {
  it("computes pace numbers for the Claude windows", () => {
    // 3h of 5h left: timeRemaining 60, elapsed 40, used 10.
    // reserve = 90 - 60 = 30; burn = 10 / 40 = 0.25.
    const fiveHour = windowSignals(claudeFiveHour, NOW);
    expect(fiveHour.kind).toBe("measured");
    if (fiveHour.kind !== "measured") return;
    expect(fiveHour.timeRemainingPercent).toBeCloseTo(60, 3);
    expect(fiveHour.reservePercentPoints).toBeCloseTo(30, 3);
    expect(fiveHour.burnMultiple).toBeCloseTo(0.25, 3);
    expect(fiveHour.status).toBe("behind");
    expect(fiveHour.confidence).toBe("established");

    // 1.75 of 7 days left: timeRemaining 25, elapsed 75, used 60.
    // reserve = 40 - 25 = 15; burn = 60 / 75 = 0.8.
    const sevenDay = windowSignals(claudeSevenDay, NOW);
    if (sevenDay.kind !== "measured") throw new Error("expected measured");
    expect(sevenDay.reservePercentPoints).toBeCloseTo(15, 3);
    expect(sevenDay.burnMultiple).toBeCloseTo(0.8, 3);
  });

  it("projects cycle-average exhaustion (codex weekly)", () => {
    // 5.25 of 7 days left: timeRemaining 75, elapsed 25 (151,200 s), used 12.
    // burn = 12 / 25 = 0.48; the remaining 88 lasts 88 / (12 / 151,200) =
    // 1,108,800 s = 12d 20h past NOW.
    const signals = windowSignals(
      {
        id: "weekly",
        label: "weekly",
        percentRemaining: 88,
        resetsAtMs: Date.parse("2026-10-19T18:00:00.000Z"),
        windowSeconds: 604_800,
      },
      NOW,
    );
    if (signals.kind !== "measured") throw new Error("expected measured");
    expect(signals.burnMultiple).toBeCloseTo(0.48, 3);
    expect(signals.projectedExhaustedAtMs).toBeDefined();
    expect(
      Math.abs((signals.projectedExhaustedAtMs as number) - Date.parse("2026-10-27T08:00:00Z")),
    ).toBeLessThan(60_000);
  });

  it("treats an untriggered window (no reset, nothing used) as fully available", () => {
    expect(windowSignals({ id: "s", label: "s", percentRemaining: 100 }, NOW)).toEqual({
      kind: "untriggered",
    });
  });

  it("is unmeasurable without trusted cycle evidence - usage but no clock, or expired reset", () => {
    expect(windowSignals({ id: "w", label: "w", percentRemaining: 55 }, NOW).kind).toBe(
      "unmeasurable",
    );
    expect(
      windowSignals(
        {
          id: "w",
          label: "w",
          percentRemaining: 55,
          resetsAtMs: NOW - 1000,
          windowSeconds: 18_000,
        },
        NOW,
      ).kind,
    ).toBe("unmeasurable");
    expect(
      windowSignals({ id: "w", label: "w", percentRemaining: 55, resetsAtMs: NOW + 1000 }, NOW)
        .kind,
    ).toBe("unmeasurable");
  });

  it("derives the cycle from a startsAt/resetsAt pair when both are trusted", () => {
    const signals = windowSignals(
      {
        id: "included_usage",
        label: "included usage",
        percentRemaining: 50,
        startsAtMs: NOW - 500_000 * 1000,
        resetsAtMs: NOW + 500_000 * 1000,
      },
      NOW,
    );
    if (signals.kind !== "measured") throw new Error("expected measured");
    expect(signals.cycleSeconds).toBe(1_000_000);
    expect(signals.timeRemainingPercent).toBeCloseTo(50, 5);
    expect(signals.status).toBe("on_pace");
  });

  it("marks a cycle under 10% elapsed as early confidence", () => {
    const signals = windowSignals(
      {
        id: "credits",
        label: "credits",
        percentRemaining: 100,
        resetsAtMs: NOW + 0.95 * 604_800 * 1000,
        windowSeconds: 604_800,
      },
      NOW,
    );
    if (signals.kind !== "measured") throw new Error("expected measured");
    expect(signals.confidence).toBe("early");
  });
});

describe("scopeSignals - spendPriority", () => {
  it("scores claude all_models = 6.4 from the week alone, the session window left out", () => {
    // 7d: 40 / 25 = 1.6, and 1.75 days out weighs 2 + 0.25 * 8 = 4.
    const scope = scopeSignals({
      scope: "all_models",
      windows: [claudeFiveHour, claudeSevenDay],
      nowMs: NOW,
    });
    expect(scope.spendPriority).toBeCloseTo(6.4, 3);
    expect(scope.effectivePercentRemaining).toBe(40);
    expect(scope.limitingWindowId).toBe("seven_day");
    expect(scope.runway.status).toBe("through_reset");
  });

  it("takes the tightest week, so a short model window lowers its scope", () => {
    // fable: 30 / 25 * 4 = 4.8, under the all-models week's 6.4.
    const scope = scopeSignals({
      scope: "model:fable",
      windows: [claudeFiveHour, claudeSevenDay, { ...claudeFable, percentRemaining: 30 }],
      nowMs: NOW,
    });
    expect(scope.spendPriority).toBeCloseTo(4.8, 3);
  });

  it("scores cursor all_models = 1.3 by its lowest monthly window", () => {
    // 12 of 30 days left (timeRemaining 40, weight 1 past a week):
    // the lowest of 70, 52 and 100 over 40 is 1.3.
    const resetsAtMs = Date.parse("2026-10-26T12:00:00.000Z");
    const cycle = 30 * 24 * 3600;
    const scope = scopeSignals({
      scope: "all_models",
      windows: [
        {
          id: "included_usage",
          label: "included usage",
          percentRemaining: 70,
          resetsAtMs,
          windowSeconds: cycle,
        },
        {
          id: "auto_usage",
          label: "auto usage",
          percentRemaining: 52,
          resetsAtMs,
          windowSeconds: cycle,
        },
        {
          id: "api_usage",
          label: "API usage",
          percentRemaining: 100,
          resetsAtMs,
          windowSeconds: cycle,
        },
      ],
      nowMs: NOW,
    });
    expect(scope.spendPriority).toBeCloseTo(1.3, 3);
    expect(scope.effectivePercentRemaining).toBe(52);
    expect(scope.limitingWindowId).toBe("auto_usage");
  });

  it("makes the whole scope unmeasurable when any bound lacks usable pace - never zero", () => {
    const scope = scopeSignals({
      scope: "all_models",
      windows: [claudeSevenDay, { id: "five_hour", label: "session", percentRemaining: 55 }],
      nowMs: NOW,
    });
    expect(scope.spendPriority).toBeUndefined();
    expect(scope.runway.status).toBe("unknown");
    expect(scope.unmeasurableWindowIds).toEqual(["five_hour"]);
    // Headroom is still known - a different claim from pace.
    expect(scope.effectivePercentRemaining).toBe(40);
  });

  it("lets an untriggered window contribute headroom without blocking the scalar", () => {
    const scope = scopeSignals({
      scope: "all_models",
      windows: [claudeSevenDay, { id: "five_hour", label: "session", percentRemaining: 100 }],
      nowMs: NOW,
    });
    // Only the week counts: 40 / 25 * 4 = 6.4.
    expect(scope.spendPriority).toBeCloseTo(6.4, 3);
    expect(scope.unmeasurableWindowIds).toBeUndefined();
  });

  it("reports exhausted_now when a bound is at zero", () => {
    const scope = scopeSignals({
      scope: "all_models",
      windows: [{ ...claudeSevenDay, percentRemaining: 0 }],
      nowMs: NOW,
    });
    expect(scope.runway.status).toBe("exhausted_now");
    expect(scope.effectivePercentRemaining).toBe(0);
  });

  // INF-1245's rule: "Score = max(0, percent left - set aside) / share of
  // window left x the captain's curve", with no upper limit.
  it("keeps two accounts minutes from their reset in order, dividing by no less than 0.1%", () => {
    const minutesLeft = (percentRemaining: number) =>
      scopeSignals({
        scope: "all_models",
        // 0.01% of the cycle left.
        windows: [
          {
            id: "weekly",
            label: "weekly",
            percentRemaining,
            resetsAtMs: NOW + 60_000,
            windowSeconds: 604_800,
          },
        ],
        nowMs: NOW,
      }).spendPriority;
    expect(minutesLeft(100)).toBeCloseTo(10_000, 3);
    expect(minutesLeft(20)).toBeCloseTo(2_000, 3);
  });

  it("projects the scope's earliest finite exhaustion with its limiting window", () => {
    const hot: QuotaWindowView = {
      id: "weekly",
      label: "weekly",
      percentRemaining: 9,
      // 5 of 7 days left, 91% burned in 2 days: exhausts well before reset.
      resetsAtMs: NOW + 5 * 24 * 3600 * 1000,
      windowSeconds: 604_800,
    };
    const scope = scopeSignals({ scope: "all_models", windows: [hot], nowMs: NOW });
    expect(scope.runway.status).toBe("projected_exhaustion");
    expect(scope.runway.limitingWindowId).toBe("weekly");
    expect(scope.runway.projectedExhaustedAtMs).toBeGreaterThan(NOW);
    // Past burn is not subtracted: 9 / (500 / 7) = 0.126, times 1 + 2 / 5.
    expect(scope.spendPriority).toBeCloseTo(0.1764, 3);
  });
});

// INF-215, the captain: the old first mate's strategy "was based on like a
// curve of how close an account is to expiry. And with a cliff of like if an
// account is twenty-four hours within expiry everything tries to go on that
// account." The floors are the approved plan's. On INF-1121, after three newer
// shapes: "I prefer my old curve here."
describe("scopeSignals - expiry curve and last-day cliff", () => {
  const HOUR = 3_600_000;
  const week = (percentRemaining: number, hoursLeft: number): QuotaWindowView => ({
    id: "seven_day",
    label: "weekly",
    percentRemaining,
    resetsAtMs: NOW + hoursLeft * HOUR,
    windowSeconds: 604_800,
  });
  const session = (percentRemaining: number): QuotaWindowView => ({
    ...claudeFiveHour,
    percentRemaining,
  });
  const read = (...windows: QuotaWindowView[]) =>
    scopeSignals({ scope: "all_models", windows, nowMs: NOW });

  it("ranks a nearer reset above a fresh week, and the last day above everything", () => {
    // 38% with 2 days: 38 / (200 / 7) * 2. Fresh, 6.9 days:
    // 100 / (690 / 7) * (1 + 0.1 / 5). 20% with 18h: 20 / (75 / 7) * 10.
    expect(read(week(38, 48)).spendPriority).toBeCloseTo(2.66, 3);
    expect(read(week(100, 165.6)).spendPriority).toBeCloseTo(1.0348, 3);
    expect(read(week(20, 18)).spendPriority).toBeCloseTo(18.6667, 3);
  });

  it("gives a one-day cycle no weight, so a daily budget never sits on the cliff", () => {
    const daily = { ...week(50, 12), id: "budget", windowSeconds: 86_400 };
    expect(read(daily).spendPriority).toBeCloseTo(1, 3);
  });

  it("scores a session-only scope by its session, and an unstarted week as 1", () => {
    // 90% left with 60% of the clock left.
    expect(read(claudeFiveHour).spendPriority).toBeCloseTo(1.5, 3);
    expect(
      read({ id: "seven_day", label: "weekly", percentRemaining: 100, windowSeconds: 604_800 })
        .spendPriority,
    ).toBe(1);
  });

  // INF-1245's rule: "A saturated five-hour window scores 0", and no score is negative.
  it("scores 0 when the session or the week has nothing left", () => {
    expect(read(session(0), week(20, 18)).spendPriority).toBe(0);
    expect(read(session(-5), week(20, 18)).spendPriority).toBe(0);
    expect(read(week(-5, 18)).spendPriority).toBe(0);
  });

  // The captain, SCR-386 ("remove number five"): an allowance with anything
  // left ranks by spend priority alone; only a spending budget keeps a line.
  it("puts no line above empty on an allowance with anything left", () => {
    const near = (...windows: QuotaWindowView[]) => read(...windows).nearFloor;
    expect(near(week(8, 18))).toBe(false);
    expect(near(week(2, 18))).toBe(false);
    expect(near(week(8, 72))).toBe(false);
    expect(near(session(10), week(60, 18))).toBe(false);
    expect(near(week(0, 72))).toBe(true);
    expect(near(week(8, -1))).toBe(false);
    // A spending budget keeps its 10% line: it caps real money.
    expect(near({ ...week(8, 12), id: "budget", windowSeconds: 86_400 })).toBe(true);
    // A spent allowance is at the floor whatever the reading beside it says.
    expect(spendBand({ effectivePercentRemaining: 0, nearFloor: false })).toBe("near_floor");
    expect(read(week(8, 18)).floorPercent).toBe(0);
    // Records saved with a 10% or 2% line still read as they were written.
    expect(spendBand({ effectivePercentRemaining: 8, floorPercent: 2, spendPriority: 7 })).toBe(
      "conserve",
    );
    expect(spendBand({ effectivePercentRemaining: 2, floorPercent: 2, spendPriority: 7 })).toBe(
      "near_floor",
    );
  });

  // The captain, SCR-386: "at two days to twenty-four hours it goes linearly
  // up to ten, and then at twenty four hours it's ten", ×1, ×2 and ×10 at its turns.
  it("weighs ×1 at 7 days, ×2 at 48 hours, ×6 at 36 and ×10 at 24 hours and inside it", () => {
    // 50% left: score = (50 / time-left percent) x weight, so the weight reads out.
    const at = (hoursLeft: number) =>
      read(week(50, hoursLeft)).spendPriority! / (50 / ((hoursLeft / 168) * 100));
    expect(at(120)).toBeCloseTo(1 + 2 / 5, 6);
    expect(at(48)).toBeCloseTo(2, 6);
    expect(at(36)).toBeCloseTo(6, 6);
    expect(at(24)).toBeCloseTo(10, 6);
    expect(at(12)).toBeCloseTo(10, 6);
  });

  it("weighs 1 at 7 days, 1.4 at 5, 2 at 2 and 10 from 1 day to the reset", () => {
    expect(expiryWeightForDays(7)).toBe(1);
    expect(expiryWeightForDays(5)).toBeCloseTo(1.4, 6);
    // Just above two days is still on the slow line: 1 + (7 - 2.05) / 5.
    expect(expiryWeightForDays(2.05)).toBeCloseTo(1.99, 6);
    expect(expiryWeightForDays(2)).toBe(2);
    expect(expiryWeightForDays(1)).toBe(10);
    expect(expiryWeightForDays(0)).toBe(10);
  });

  // INF-234: spending budgets cap real-money pay-per-use spend rather than
  // prepaid allowance expiring unused, so they take no expiry weight and keep
  // the regular 10% floor across week, month and 25-hour DST-day periods.
  it("exempts spending budgets from expiry pull and keeps their 10% line", () => {
    const budget = (percentRemaining: number, hoursLeft: number, windowSeconds: number) =>
      scopeSignals({
        scope: "all_models",
        nowMs: NOW,
        budget: true,
        windows: [
          {
            id: "budget",
            label: "budget",
            percentRemaining,
            resetsAtMs: NOW + hoursLeft * HOUR,
            windowSeconds,
          },
        ],
      });
    const weekAt6h = budget(8, 6, 7 * 24 * 3600);
    // Weight is 1: remaining / timeRemainingPercent = 8 / (6 / 168 * 100) = 2.24, not 22.4.
    expect(weekAt6h.spendPriority).toBeCloseTo(8 / ((6 / 168) * 100), 5);
    expect(weekAt6h.nearFloor).toBe(true);
    expect(weekAt6h.floorPercent).toBe(10);

    const monthAt12h = budget(8, 12, 30 * 24 * 3600);
    expect(monthAt12h.spendPriority).toBeCloseTo(8 / ((12 / 720) * 100), 5);
    expect(monthAt12h.nearFloor).toBe(true);
    expect(monthAt12h.floorPercent).toBe(10);

    // A 25-hour fall-back day exceeds 86,400s but is still a spending budget.
    const dstDay = budget(8, 6, 25 * 3600);
    expect(dstDay.spendPriority).toBeCloseTo(8 / ((6 / 25) * 100), 5);
    expect(dstDay.nearFloor).toBe(true);
    expect(dstDay.floorPercent).toBe(10);

    // providerScopes marks any row carrying row.budget even if window ids differ.
    const row: QuotaProviderView = {
      provider: "openrouter",
      label: "OpenRouter",
      status: "ok",
      stale: false,
      budget: { usd: 20, period: "week", spent: 18.4, partial: false },
      windows: [
        {
          id: "budget",
          label: "week budget",
          percentRemaining: 8,
          resetsAtMs: NOW + 6 * HOUR,
          windowSeconds: 7 * 24 * 3600,
        },
      ],
    };
    const scoped = providerScopes(row, NOW).allModels;
    expect(scoped?.spendPriority).toBeCloseTo(8 / ((6 / 168) * 100), 5);
    expect(scoped?.nearFloor).toBe(true);
    expect(scoped?.floorPercent).toBe(10);
  });
});

// The captain, SCR-386 ("remove number five"): on Monday 14 December, 1:59 PM,
// Account 3 had 2% left and reset at 3 PM. The old 2% last-day line ranked it
// after the two accounts with room; with no line above empty it goes first.
// Readings are the three Claude accounts' seven-day windows as the app recorded
// them in that routing decision.
describe("scopeSignals - an account with 2% left an hour before its reset", () => {
  const MEASURED_AT = 1_797_217_159_883;
  const week = (percentRemaining: number, resetsAtMs: number): QuotaWindowView => ({
    id: "seven_day",
    label: "weekly",
    percentRemaining,
    resetsAtMs,
    windowSeconds: 604_800,
  });
  const account = (id: string, percentRemaining: number, resetsAtMs: number) => {
    const scope = scopeSignals({
      scope: "all_models",
      windows: [week(percentRemaining, resetsAtMs)],
      nowMs: MEASURED_AT,
    });
    return {
      id,
      effectivePercentRemaining: scope.effectivePercentRemaining,
      spendPriority: scope.spendPriority,
      nearFloor: scope.nearFloor,
      floorPercent: scope.floorPercent,
      lastsThroughReset: scope.runway.status === "through_reset",
    };
  };

  it("ranks the account with 2% left first, not last", () => {
    const accounts = [
      account("account-1", 36, 1_797_386_400_415),
      account("account-2", 61, 1_797_487_200_404),
      account("account-3", 2, 1_797_220_800_404),
    ];
    expect(accounts.map((entry) => bandOf(entry))).toEqual(["room", "room", "room"]);
    expect([...accounts].sort(compareBandRank)[0]?.id).toBe("account-3");
  });
});

describe("classifyProviderWindows / providerScopes", () => {
  it("keeps a model window out of the account-wide bound (it scopes only itself)", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      status: "ok",
      stale: false,
      windows: [claudeFiveHour, claudeSevenDay, claudeFable],
    };
    const view = providerScopes(row, NOW);
    expect(view.allModels?.boundedBy).toEqual(["five_hour", "seven_day"]);
    expect(view.allModels?.effectivePercentRemaining).toBe(40);
    const fable = view.scopes.find((scope) => scope.scope === "model:fable");
    expect(fable?.boundedBy).toEqual(["five_hour", "seven_day", "model:fable"]);
  });

  it("scopes Claude's per-model weeklies and excludes overage windows from every bound", () => {
    const { bounding, scoped, excluded } = classifyProviderWindows("claude", [
      { id: "five_hour", label: "session", percentRemaining: 90 },
      { id: "seven_day", label: "weekly", percentRemaining: 40 },
      { id: "seven_day_opus", label: "weekly (Opus)", percentRemaining: 12 },
      { id: "seven_day_overage_included", label: "weekly (with overage)", percentRemaining: 80 },
      { id: "overage", label: "overage", percentRemaining: 100 },
    ]);
    expect(bounding.map((window) => window.id)).toEqual(["five_hour", "seven_day"]);
    expect([...scoped.keys()]).toEqual(["model:opus"]);
    expect(excluded.map((window) => window.id)).toEqual(["seven_day_overage_included", "overage"]);
  });

  it("reports nothing derived for a stale row - a stale percentage is not current headroom", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      status: "ok",
      stale: true,
      windows: [claudeFiveHour, claudeSevenDay],
    };
    expect(providerScopes(row, NOW)).toEqual({ combined: false, scopes: [] });
  });
});

describe("formatDurationShort", () => {
  it("renders days/hours/minutes at the right grain", () => {
    expect(formatDurationShort(5 * 24 * 3600 * 1000 + 19 * 3600 * 1000)).toBe("5d 19h");
    expect(formatDurationShort(7 * 3600 * 1000 + 21 * 60 * 1000)).toBe("7h 21m");
    expect(formatDurationShort(40 * 60 * 1000)).toBe("40m");
    expect(formatDurationShort(-5)).toBe("0m");
  });
});

// INF-1714 (the captain approved floor 10% and "A · Balance inside the band"):
// the band decides first, then spend priority inside it.
describe("spendBand / compareBandRank (crew allowance bands)", () => {
  it("reads the near-floor from the headroom at or below the floor, before the score", () => {
    const at = { effectivePercentRemaining: CREW_NEAR_FLOOR_PERCENT, spendPriority: 2 };
    expect(spendBand({ ...at, lastsThroughReset: true })).toBe("near_floor");
    expect(spendBand({ ...at, effectivePercentRemaining: CREW_NEAR_FLOOR_PERCENT + 0.5 })).toBe(
      "conserve",
    );
    expect(
      spendBand({
        ...at,
        effectivePercentRemaining: CREW_NEAR_FLOOR_PERCENT + 0.5,
        lastsThroughReset: true,
      }),
    ).toBe("room");
    // A reading with headroom but no usable pace is unknown, never healthy.
    expect(spendBand({ effectivePercentRemaining: 60 })).toBe("unknown");
    expect(spendBand({})).toBe("unknown");
    // A near-floor reading with no score is still near-floor: known allowance.
    expect(spendBand({ effectivePercentRemaining: 4 })).toBe("near_floor");
  });

  it("ranks room and conserve as one tier by score, above the floor and unknown", () => {
    const room = { effectivePercentRemaining: 60, spendPriority: -2, lastsThroughReset: true };
    const conserve = { effectivePercentRemaining: 20, spendPriority: 5, lastsThroughReset: false };
    const nearFloor = { effectivePercentRemaining: 4, spendPriority: 9, lastsThroughReset: true };
    const unknown = { effectivePercentRemaining: 90 };
    const sorted = [unknown, nearFloor, conserve, room].sort(compareBandRank);
    expect(sorted).toEqual([conserve, room, nearFloor, unknown]);
    expect(compareBandRank({ ...room, spendPriority: 1 }, room)).toBeLessThan(0);
  });

  it("keeps a carried band over the adjusted facts beside it", () => {
    // Active tasks lowered this reading; the carried band stays above the floor.
    const charged = {
      effectivePercentRemaining: 4,
      spendPriority: -0.4,
      lastsThroughReset: false,
      band: "room" as const,
    };
    const other = { effectivePercentRemaining: 4, spendPriority: 9, lastsThroughReset: true };
    expect(bandOf(charged)).toBe("room");
    expect(compareBandRank(charged, other)).toBeLessThan(0);
  });
});
