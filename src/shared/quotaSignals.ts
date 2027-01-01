import { SPEND_WINDOW_ID } from "./budget.ts";
import type { QuotaProviderView, QuotaWindowView } from "./quota";

/**
 * Derived quota signals: Infinitary's own quota math.
 * Everything here is pure and recomputed from a snapshot's windows plus a
 * clock, never persisted: a projection is only honest at the moment it is
 * read.
 *
 * The core vocabulary:
 * - reserve = percentRemaining - timeRemainingPercent (± the on-pace
 *   deadband). Negative reserve is "ahead" of the reset clock - burning
 *   faster than linear, conserve. Positive is "behind" - allowance on track
 *   to go unused.
 * - burnMultiple = percentUsed / elapsedPercent: the cycle-average spend
 *   rate against the clock.
 * - spendPriority (per scope): how urgently its allowance should be spent
 *   before it expires. For each bounding window longer than a session (all
 *   of them when none is), percentRemaining / timeRemainingPercent, times a
 *   weight that rises as the reset nears (`expiryWeight`); the scope scalar
 *   is the lowest of these, never below 0. 1 is a share left equal
 *   to the share of the cycle left. Past burn is not subtracted: what was
 *   spent says nothing about whether the rest will be used.
 *
 * Uncertainty is disclosed, never invented: a bounding window without usable
 *   pace makes the whole scope's runway/spendPriority unknown (an unknown
 *   window is never assumed healthy and never treated as zero). The one
 *   exception is an untriggered window - no reset clock, zero usage - which
 *   is fully available and blocks nothing.
 */

export type PaceStatus = "ahead" | "on_pace" | "behind" | "unknown";

/** Within ±1 percentage point of the linear clock, rounding noise is on pace. */
const PACE_DEADBAND = 1;
/** A cycle less than 10% elapsed projects with early confidence. */
const EARLY_ELAPSED_PERCENT = 10;
/**
 * The least share of time left a score divides by, so a window seconds from
 * its reset stays finite. The score has no upper limit: two accounts in their
 * last hours both pass any limit and would tie there.
 */
const LEAST_TIME_REMAINING_PERCENT = 0.1;
/** A window of five hours or less caps a burst; it is not what expires unused. */
const SESSION_MAX_SECONDS = 5 * 3600;
const DAY_SECONDS = 86_400;
/** Days to the reset at and beyond which an expiring allowance weighs nothing extra (×1). */
export const EXPIRY_WEIGHT_START_DAYS = 7;
/** Days to the reset where the weight reaches ×2 and the steeper line begins. */
export const EXPIRY_WEIGHT_RAMP_DAYS = 2;
/** Days to the reset at and inside which the weight stays at ×10. */
export const EXPIRY_WEIGHT_LAST_DAY_DAYS = 1;
export const EXPIRY_WEIGHT_RAMP = 2;
/** The share of its allowance the first mate's account keeps from crew work (`accountRouter.ts`); Settings names it too. */
export const FLAGSHIP_RESERVE_FLOOR_PERCENT = 15;
export const EXPIRY_WEIGHT_LAST_DAY = 10;

/**
 * The weight of an allowance by days to its reset: 1 at seven days or more,
 * a line to 2 at two days, a steeper line to 10 at one day, 10 inside it.
 * A cycle of a day or less is always inside its last day, so it gets no weight.
 * The slow part divides by 5, not by the week's 6, so it meets the line to 2
 * exactly at the turn.
 */
export function expiryWeightForDays(days: number): number {
  if (days >= EXPIRY_WEIGHT_START_DAYS) return 1;
  if (days >= EXPIRY_WEIGHT_RAMP_DAYS) {
    return (
      1 +
      ((EXPIRY_WEIGHT_START_DAYS - days) / (EXPIRY_WEIGHT_START_DAYS - EXPIRY_WEIGHT_RAMP_DAYS)) *
        (EXPIRY_WEIGHT_RAMP - 1)
    );
  }
  if (days > EXPIRY_WEIGHT_LAST_DAY_DAYS) {
    return (
      EXPIRY_WEIGHT_RAMP +
      ((EXPIRY_WEIGHT_RAMP_DAYS - days) / (EXPIRY_WEIGHT_RAMP_DAYS - EXPIRY_WEIGHT_LAST_DAY_DAYS)) *
        (EXPIRY_WEIGHT_LAST_DAY - EXPIRY_WEIGHT_RAMP)
    );
  }
  return EXPIRY_WEIGHT_LAST_DAY;
}

export function expiryWeight(cycleSeconds: number, remainingSeconds: number): number {
  if (cycleSeconds <= DAY_SECONDS) return 1;
  return expiryWeightForDays(remainingSeconds / DAY_SECONDS);
}

export type WindowSignals =
  | {
      kind: "measured";
      status: PaceStatus;
      reservePercentPoints: number;
      burnMultiple: number;
      timeRemainingPercent: number;
      elapsedPercent: number;
      cycleSeconds: number;
      /** Present only when the cycle-average burn exhausts the window. */
      projectedExhaustedAtMs?: number;
      confidence: "early" | "established";
    }
  /** No reset clock and nothing used: fully available, not yet started. */
  | { kind: "untriggered" }
  /** Headroom may be known, but pace/projection cannot be computed. */
  | { kind: "unmeasurable" };

function cycleSecondsOf(window: QuotaWindowView): number | undefined {
  return window.startsAtMs !== undefined &&
    window.resetsAtMs !== undefined &&
    window.resetsAtMs > window.startsAtMs
    ? (window.resetsAtMs - window.startsAtMs) / 1000
    : window.windowSeconds;
}

/** Whether a window caps a burst rather than expiring unused; one of unknown length counts as one. */
export function isSessionWindow(window: QuotaWindowView): boolean {
  return (cycleSecondsOf(window) ?? 0) <= SESSION_MAX_SECONDS;
}

/**
 * Pace from trusted cycle evidence only: a startsAt+resetsAt pair, or a
 * provider-owned cycle length with resetsAt. Nothing is inferred from labels.
 */
export function windowSignals(window: QuotaWindowView, nowMs: number): WindowSignals {
  const remaining = window.percentRemaining;
  if (window.resetsAtMs === undefined) {
    // Not yet triggered (a session window before its first request) reads as
    // fully available rather than a data gap - but only with zero usage; any
    // other shape without a clock is a real gap.
    if (remaining !== undefined && remaining >= 100) return { kind: "untriggered" };
    return { kind: "unmeasurable" };
  }
  if (remaining === undefined) return { kind: "unmeasurable" };
  const cycleSeconds = cycleSecondsOf(window);
  if (!cycleSeconds || cycleSeconds <= 0) return { kind: "unmeasurable" };
  const remainingSeconds = (window.resetsAtMs - nowMs) / 1000;
  // An expired reset, or one so close the clock has effectively run out, is
  // unmeasurable rather than infinite spend priority.
  if (remainingSeconds <= 0) return { kind: "unmeasurable" };
  const timeRemainingPercent = Math.min(100, (100 * remainingSeconds) / cycleSeconds);
  const elapsedPercent = 100 - timeRemainingPercent;
  const used = 100 - remaining;
  let burnMultiple: number;
  if (elapsedPercent > 0) {
    burnMultiple = Math.max(0, used) / elapsedPercent;
  } else if (used <= 0) {
    burnMultiple = 0;
  } else {
    return { kind: "unmeasurable" };
  }
  const reservePercentPoints = remaining - timeRemainingPercent;
  const status: PaceStatus =
    Math.abs(reservePercentPoints) <= PACE_DEADBAND
      ? "on_pace"
      : reservePercentPoints < 0
        ? "ahead"
        : "behind";
  const elapsedSeconds = (cycleSeconds * elapsedPercent) / 100;
  const projectedExhaustedAtMs =
    burnMultiple > 0 && elapsedSeconds > 0 && used > 0
      ? nowMs + (remaining / (used / elapsedSeconds)) * 1000
      : undefined;
  return {
    kind: "measured",
    status,
    reservePercentPoints,
    burnMultiple,
    timeRemainingPercent,
    elapsedPercent,
    cycleSeconds,
    ...(projectedExhaustedAtMs !== undefined ? { projectedExhaustedAtMs } : {}),
    confidence: elapsedPercent < EARLY_ELAPSED_PERCENT ? "early" : "established",
  };
}

export type RunwayStatus = "exhausted_now" | "projected_exhaustion" | "through_reset" | "unknown";

export type ScopeSignals = {
  scope: string;
  /** Window ids whose limits jointly bound this scope. */
  boundedBy: string[];
  /** Min headroom across bounding windows; absent when any bound is unread. */
  effectivePercentRemaining?: number;
  /** The window supplying that minimum. */
  limitingWindowId?: string;
  pace: PaceStatus | "mixed";
  runway: {
    status: RunwayStatus;
    projectedExhaustedAtMs?: number;
    limitingWindowId?: string;
    confidence?: "early" | "established";
  };
  /** Absent means unmeasurable - a completely different claim from 0. */
  spendPriority?: number;
  /** The window `spendPriority` came from; absent when none has started, so the score is a full share. */
  decidingWindowId?: string;
  /** Some bound is at or below its near-floor; absent when headroom is unknown. */
  nearFloor?: boolean;
  /** The near-floor percentage that applied to this scope; absent when headroom is unknown. */
  floorPercent?: number;
  /** The bounding windows that block runway/spendPriority, when any do. */
  unmeasurableWindowIds?: string[];
};

export function scopeSignals(input: {
  scope: string;
  windows: QuotaWindowView[];
  nowMs: number;
  /** A pay-per-use spending budget: no expiry weight, and the near-floor of `CREW_NEAR_FLOOR_PERCENT`, where an allowance has none. */
  budget?: boolean;
}): ScopeSignals {
  const boundedBy = input.windows.map((window) => window.id);
  const perWindow = input.windows.map((window) => ({
    window,
    signals: windowSignals(window, input.nowMs),
  }));

  // Headroom: the min across bounds with a read percentage (an untriggered
  // window's 100% still counts). A bound with no percentage at all leaves
  // headroom unknown rather than overstated.
  let effectivePercentRemaining: number | undefined;
  let limitingWindowId: string | undefined;
  let headroomUnknown = false;
  for (const { window } of perWindow) {
    if (typeof window.percentRemaining !== "number") {
      headroomUnknown = true;
      continue;
    }
    if (
      effectivePercentRemaining === undefined ||
      window.percentRemaining < effectivePercentRemaining
    ) {
      effectivePercentRemaining = window.percentRemaining;
      limitingWindowId = window.id;
    }
  }
  if (headroomUnknown) {
    effectivePercentRemaining = undefined;
    limitingWindowId = undefined;
  }

  const statuses = new Set<PaceStatus>();
  for (const { signals } of perWindow) {
    if (signals.kind === "measured") statuses.add(signals.status);
    else if (signals.kind === "unmeasurable") statuses.add("unknown");
  }
  const known = [...statuses].filter((status) => status !== "unknown");
  const pace: ScopeSignals["pace"] = known.length > 1 ? "mixed" : (known[0] ?? "unknown");

  // A bounding window without usable pace blocks the scope's projections.
  const unmeasurableWindowIds = perWindow
    .filter((entry) => entry.signals.kind === "unmeasurable")
    .map((entry) => entry.window.id);

  // Runway: exhausted-now wins outright; otherwise every bound must be
  // measurable (or untriggered) before any through-reset claim is made.
  const exhausted = perWindow.find(
    (entry) =>
      typeof entry.window.percentRemaining === "number" && entry.window.percentRemaining <= 0,
  );
  let runway: ScopeSignals["runway"];
  if (exhausted) {
    runway = { status: "exhausted_now", limitingWindowId: exhausted.window.id };
  } else if (unmeasurableWindowIds.length > 0 || perWindow.length === 0) {
    runway = { status: "unknown" };
  } else {
    let earliest:
      | { atMs: number; windowId: string; confidence: "early" | "established" }
      | undefined;
    let anyEarly = false;
    for (const { window, signals } of perWindow) {
      if (signals.kind !== "measured") continue;
      if (signals.confidence === "early") anyEarly = true;
      if (
        signals.projectedExhaustedAtMs !== undefined &&
        window.resetsAtMs !== undefined &&
        signals.projectedExhaustedAtMs < window.resetsAtMs &&
        (!earliest || signals.projectedExhaustedAtMs < earliest.atMs)
      ) {
        earliest = {
          atMs: signals.projectedExhaustedAtMs,
          windowId: window.id,
          confidence: signals.confidence,
        };
      }
    }
    runway = earliest
      ? {
          status: "projected_exhaustion",
          projectedExhaustedAtMs: earliest.atMs,
          limitingWindowId: earliest.windowId,
          confidence: earliest.confidence,
        }
      : { status: "through_reset", confidence: anyEarly ? "early" : "established" };
  }

  // spendPriority: the lowest expiry score across the bounds longer than a
  // session; any unmeasurable bound makes the whole scope unknown.
  // A spending budget caps real-money pay-per-use spend rather than prepaid
  // allowance expiring unused, so it keeps pace weight 1 and the 10% near-floor.
  const isBudgetWindow = (entry: (typeof perWindow)[number]) =>
    input.budget === true || entry.window.id === SPEND_WINDOW_ID;
  let spendPriority: number | undefined;
  let decidingWindowId: string | undefined;
  if (unmeasurableWindowIds.length === 0 && perWindow.length > 0) {
    const long = perWindow.filter(({ window }) => !isSessionWindow(window));
    const scores = (long.length > 0 ? long : perWindow).flatMap((entry) => {
      const { signals } = entry;
      if (signals.kind !== "measured") return [];
      const remaining = signals.reservePercentPoints + signals.timeRemainingPercent;
      const remainingSeconds = (signals.cycleSeconds * signals.timeRemainingPercent) / 100;
      const weight = isBudgetWindow(entry)
        ? 1
        : expiryWeight(signals.cycleSeconds, remainingSeconds);
      const timeLeft = Math.max(signals.timeRemainingPercent, LEAST_TIME_REMAINING_PERCENT);
      return [{ id: entry.window.id, score: (Math.max(0, remaining) / timeLeft) * weight }];
    });
    const lowest = scores.reduce<(typeof scores)[number] | undefined>(
      (least, next) => (least && least.score <= next.score ? least : next),
      undefined,
    );
    // A scope whose every long cycle has not started is a full share of a full cycle.
    spendPriority = lowest?.score ?? 1;
    decidingWindowId = lowest?.id;
    // An expiring week must not keep drawing work its session window cannot
    // hold, whether the session is spent or active tasks take all it has left.
    const spentSession = perWindow.find(
      ({ window }) => isSessionWindow(window) && (window.percentRemaining ?? 1) <= 0,
    );
    if (spentSession) {
      spendPriority = 0;
      decidingWindowId = spentSession.window.id;
    }
  }

  // Only a spending budget keeps a line above empty: it caps real money. An
  // allowance with anything left ranks by spend priority alone.
  const windowFloor = (entry: (typeof perWindow)[number]): number =>
    isBudgetWindow(entry) ? CREW_NEAR_FLOOR_PERCENT : 0;
  let triggeredFloor: number | undefined;
  let limitingFloor: number | undefined;
  for (const entry of perWindow) {
    const { percentRemaining } = entry.window;
    if (percentRemaining === undefined) continue;
    const floor = windowFloor(entry);
    if (entry.window.id === limitingWindowId) limitingFloor = floor;
    if (percentRemaining <= floor) {
      triggeredFloor = triggeredFloor === undefined ? floor : Math.max(triggeredFloor, floor);
    }
  }
  const nearFloor = triggeredFloor !== undefined;
  const floorPercent =
    effectivePercentRemaining === undefined ? undefined : (triggeredFloor ?? limitingFloor ?? 0);

  return {
    scope: input.scope,
    boundedBy,
    ...(effectivePercentRemaining !== undefined ? { effectivePercentRemaining } : {}),
    ...(limitingWindowId !== undefined ? { limitingWindowId } : {}),
    pace,
    runway,
    ...(spendPriority !== undefined ? { spendPriority } : {}),
    ...(decidingWindowId !== undefined ? { decidingWindowId } : {}),
    ...(effectivePercentRemaining !== undefined ? { nearFloor } : {}),
    ...(floorPercent !== undefined ? { floorPercent } : {}),
    ...(unmeasurableWindowIds.length > 0 ? { unmeasurableWindowIds } : {}),
  };
}

/** Overage and extra-usage windows: credits past the plan, which bound none of its allowance. */
export function boundsNothing(windowId: string): boolean {
  return windowId.includes("overage") || windowId.includes("extra_usage");
}

/**
 * How one provider's windows bound its scopes, following each vendor's
 * semantics: account-wide windows jointly bound
 * "all_models"; a model- or product-scoped window bounds only its own scope
 * (on top of the account-wide bounds) and never drags the account minimum
 * down; overage/extra-credit windows bound nothing. Every offered provider
 * has a known account-wide bound, so a combined minimum is reported.
 */
export function classifyProviderWindows(
  quotaId: string,
  windows: QuotaWindowView[],
): {
  /** Whether an account-wide combined bound exists for this provider. */
  combined: boolean;
  /** Account-wide bounding windows (empty when `combined` is false). */
  bounding: QuotaWindowView[];
  /** Scope id -> that scope's own extra windows (model/product/feature). */
  scoped: Map<string, QuotaWindowView[]>;
  /** Windows that bound nothing (overage / extra usage). */
  excluded: QuotaWindowView[];
} {
  const bounding: QuotaWindowView[] = [];
  const scoped = new Map<string, QuotaWindowView[]>();
  const excluded: QuotaWindowView[] = [];
  const addScoped = (scope: string, window: QuotaWindowView) => {
    const rows = scoped.get(scope) ?? [];
    rows.push(window);
    scoped.set(scope, rows);
  };
  for (const window of windows) {
    const id = window.id;
    if (boundsNothing(id)) {
      excluded.push(window);
      continue;
    }
    const modelMatch = id.match(/^model:(.+?)(?::\d+[a-z]+)?$/);
    if (modelMatch?.[1]) {
      addScoped(`model:${modelMatch[1]}`, window);
      continue;
    }
    // Claude's per-model weeklies ("seven_day_opus") scope like model windows.
    const claudeModel = id.match(/^seven_day_(.+)$/);
    if (claudeModel?.[1]) {
      addScoped(`model:${claudeModel[1]}`, window);
      continue;
    }
    if (id.startsWith("code_review")) {
      addScoped("code_review", window);
      continue;
    }
    if ((quotaId === "grok" || quotaId === "copilot") && id.startsWith("product:")) {
      addScoped(id, window);
      continue;
    }
    bounding.push(window);
  }
  return { combined: true, bounding, scoped, excluded };
}

export type ProviderScopeView = {
  combined: boolean;
  /** The account-wide scope, when a combined bound exists with windows. */
  allModels?: ScopeSignals;
  /** Every narrower scope (model/product/feature), by scope id. */
  scopes: ScopeSignals[];
};

/**
 * Whether a window is a reading of a cycle that has ended: Antigravity's
 * five-hour limit once its reset passes, since its report is read only while
 * work runs or on a press and may stand for hours. Such a reading is drawn as
 * a past one and is never what the account has left now.
 */
export function cycleEnded(
  provider: string,
  window: Pick<QuotaWindowView, "id" | "resetsAtMs">,
  nowMs: number,
): boolean {
  return (
    provider === "antigravity" &&
    window.id.startsWith("model:") &&
    window.id.endsWith(":5h") &&
    window.resetsAtMs !== undefined &&
    window.resetsAtMs <= nowMs
  );
}

/** The windows that say what the account has left now, for every reader that sums a row up. */
export function currentWindows(
  row: Pick<QuotaProviderView, "provider" | "windows">,
  nowMs: number,
): QuotaWindowView[] {
  return row.windows.filter((window) => !cycleEnded(row.provider, window, nowMs));
}

/**
 * All scope signals for one account row. A stale row deliberately reports
 * nothing derived: a stale raw percentage must never read as current
 * headroom (the raw windows stay visible for diagnostics, marked stale).
 * The one exception is routing's read of a held Claude row, which
 * `routingRow` in src/core/quota/catalog.ts hands over through only the
 * windows whose reset is still ahead (docs/quota.md, "A rejected sign-in is
 * held"); the Subscriptions row still reads it here, stale.
 */
export function providerScopes(row: QuotaProviderView, nowMs: number): ProviderScopeView {
  if (row.status !== "ok" || row.stale) return { combined: false, scopes: [] };
  const { combined, bounding, scoped } = classifyProviderWindows(
    row.provider,
    currentWindows(row, nowMs),
  );
  const budget = row.budget ? { budget: true as const } : {};
  const allModels =
    combined && bounding.length > 0
      ? scopeSignals({ scope: "all_models", windows: bounding, nowMs, ...budget })
      : undefined;
  const scopes = [...scoped.entries()].map(([scope, extra]) =>
    scopeSignals({
      scope,
      // A named scope is bounded by the account-wide windows plus its own.
      windows: combined ? [...bounding, ...extra] : extra,
      nowMs,
      ...budget,
    }),
  );
  return { combined, ...(allModels ? { allModels } : {}), scopes };
}

/** The ranking facts of one candidate model or account. */
export type SpendRank = { spendPriority?: number; lastsThroughReset?: boolean };

/**
 * The spend-ranking group: a known score (0), then an unmeasurable one (1).
 * Whether it is projected to run out first does not divide them: that reads
 * past burn, which would hold work back from an allowance about to expire.
 */
export function spendGroup(rank: SpendRank): number {
  return typeof rank.spendPriority === "number" ? 0 : 1;
}

/**
 * Highest spend priority first, any known score above an unmeasurable one.
 * Equal ranks compare 0, so the caller's own tiebreak decides.
 */
export function compareSpendRank(a: SpendRank, b: SpendRank): number {
  const group = spendGroup(a) - spendGroup(b);
  if (group !== 0) return group;
  if (typeof a.spendPriority === "number" && typeof b.spendPriority === "number") {
    return b.spendPriority - a.spendPriority;
  }
  return 0;
}

/**
 * The near-floor line of a spending budget (INF-1714), which caps real money:
 * a known budget at or below it ranks after every allowance above it. An
 * allowance with anything left has no line; it ranks by spend priority alone.
 * It is not the first mate's 15% reserve. Saved records that carry a 10% or
 * 2% floorPercent still read as they were written.
 */
export const CREW_NEAR_FLOOR_PERCENT = 10;

/**
 * The four crew allowance bands, in order (INF-1714): room - with something
 * left, a known score, projected to last through every reset; conserve -
 * with something left, a known score, projected to run out first; near-floor -
 * a used-up allowance, or a spending budget at or below its line; unknown -
 * no usable reading.
 * Room and conserve name the runway and rank as one tier (`bandTier`).
 * A band is read from the unadjusted reading only: an estimate of placed
 * work orders candidates inside a tier and never moves one between bands.
 * A fifth band, credits, comes last (INF-4104 piece 2): a spent allowance
 * whose account keeps going on credits, after every included allowance.
 */
export type SpendBand = "room" | "conserve" | "near_floor" | "unknown" | "credits";

export const SPEND_BANDS: readonly SpendBand[] = [
  "room",
  "conserve",
  "near_floor",
  "unknown",
  "credits",
];

export type BandFacts = SpendRank & {
  effectivePercentRemaining?: number;
  /** The scope's own near-floor reading (`ScopeSignals.nearFloor`). */
  nearFloor?: boolean;
  /** The near-floor percentage that applied to the scope (`ScopeSignals.floorPercent`). */
  floorPercent?: number;
  onCredits?: boolean;
};

/**
 * A known allowance at or below its near-floor. A spent one always is, since a
 * held account reads as spent beside a reading that still shows room.
 */
export function atNearFloor(raw: BandFacts, floorPercent = CREW_NEAR_FLOOR_PERCENT): boolean {
  const left = raw.effectivePercentRemaining;
  if (typeof left !== "number") return false;
  return left <= 0 || (raw.nearFloor ?? left <= (raw.floorPercent ?? floorPercent));
}

/**
 * A known allowance that is spent and not carried on credits: nothing
 * serves on it until its reset.
 */
export function allowanceSpent(raw: BandFacts): boolean {
  return (
    typeof raw.effectivePercentRemaining === "number" &&
    raw.effectivePercentRemaining <= 0 &&
    raw.onCredits !== true
  );
}

export function spendBand(raw: BandFacts, floorPercent = CREW_NEAR_FLOOR_PERCENT): SpendBand {
  if (raw.onCredits === true) return "credits";
  if (atNearFloor(raw, floorPercent)) return "near_floor";
  if (typeof raw.spendPriority !== "number") return "unknown";
  return raw.lastsThroughReset === true ? "room" : "conserve";
}

/**
 * A crew candidate's ranking facts: `band` is the band of its unadjusted
 * reading, when a placed-work adjustment replaced the score beside it;
 * absent, the band is read from these facts, which are then unadjusted.
 */
export type BandRank = BandFacts & { band?: SpendBand };

export function bandOf(rank: BandRank): SpendBand {
  return rank.band ?? spendBand(rank);
}

/**
 * The order work that ran out moves in (docs/claude-client.md, "Moving work
 * between Claude accounts"): the most measured room first, so the next
 * run-out comes as late as it can; then an account with no reading; last,
 * one serving on its credits. Spend priority, bands and the pin never weigh
 * here. This Mac's accounts and each computer's that runs work share it.
 */
export function compareRunOutRoom(
  a: { onCredits?: boolean; effectivePercentRemaining?: number },
  b: { onCredits?: boolean; effectivePercentRemaining?: number },
): number {
  const rank = (row: typeof a) =>
    row.onCredits ? -2 : row.effectivePercentRemaining === undefined ? -1 : 0;
  return (
    rank(b) - rank(a) || (b.effectivePercentRemaining ?? 0) - (a.effectivePercentRemaining ?? 0)
  );
}

/** A band's place in the order: room and conserve share the first. */
export function bandTier(band: SpendBand): number {
  return band === "conserve" ? SPEND_BANDS.indexOf("room") : SPEND_BANDS.indexOf(band);
}

/**
 * Crew ranking (INF-1714): the band's tier first, then the highest spend
 * priority inside it (adjusted for active tasks where it was). Equal ranks compare 0,
 * so the caller's own tiebreak decides. The first mate and the decision
 * models keep `compareSpendRank`.
 */
export function compareBandRank(a: BandRank, b: BandRank): number {
  const band = bandTier(bandOf(a)) - bandTier(bandOf(b));
  if (band !== 0) return band;
  if (typeof a.spendPriority === "number" && typeof b.spendPriority === "number") {
    return b.spendPriority - a.spendPriority;
  }
  if (typeof a.spendPriority === "number") return -1;
  if (typeof b.spendPriority === "number") return 1;
  return 0;
}
