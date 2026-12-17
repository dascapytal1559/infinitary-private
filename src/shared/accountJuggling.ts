import type { QuotaProviderView } from "./quota";
import { servedProviderOf } from "./quota";
import {
  classifyProviderWindows,
  EXPIRY_WEIGHT_LAST_DAY_DAYS,
  EXPIRY_WEIGHT_RAMP_DAYS,
  EXPIRY_WEIGHT_START_DAYS,
  expiryWeight,
  expiryWeightForDays,
} from "./quotaSignals";

/**
 * What Settings → Intelligence → Account juggling draws of the account
 * ranking (docs/quota.md, "Which account serves"): the weight curve and a dot
 * for each account at its own reset. Every value comes from `expiryWeight`,
 * the function the ranking reads, so the drawing cannot drift from the rule.
 */

const DAY_MS = 86_400_000;
const DAY_SECONDS = 86_400;

export type CurvePoint = { days: number; weight: number };

/** The three turns of the curve, by days to the reset, each with its weight. */
export function curveTurns(): CurvePoint[] {
  return [EXPIRY_WEIGHT_START_DAYS, EXPIRY_WEIGHT_RAMP_DAYS, EXPIRY_WEIGHT_LAST_DAY_DAYS].map(
    (days) => ({ days, weight: expiryWeightForDays(days) }),
  );
}

/** The curve's corners from the first turn to the reset; between them it is a straight line. */
export function curveCorners(): CurvePoint[] {
  return [...curveTurns(), { days: 0, weight: expiryWeightForDays(0) }];
}

export type JugglingDot = {
  accountId: string;
  provider: string;
  name: string;
  days: number;
  weight: number;
};

/**
 * A dot for each account of a provider that has two or more, at the reset of
 * the account-wide window longer than a day that comes first, weighed as the
 * ranking weighs it. A stale or unread row has no dot.
 */
export function jugglingDots(
  rows: readonly QuotaProviderView[],
  now: number,
  nameOf: (row: QuotaProviderView) => string,
): JugglingDot[] {
  const byProvider = new Map<string, QuotaProviderView[]>();
  for (const row of rows) {
    if (row.accountId === undefined) continue;
    const key = servedProviderOf(row.provider);
    byProvider.set(key, [...(byProvider.get(key) ?? []), row]);
  }
  const dots: JugglingDot[] = [];
  for (const [provider, accounts] of byProvider) {
    if (accounts.length < 2) continue;
    for (const row of accounts) {
      if (row.status !== "ok" || row.stale || row.accountId === undefined) continue;
      const window = classifyProviderWindows(row.provider, row.windows)
        .bounding.filter(
          (entry) =>
            (entry.windowSeconds ?? 0) > DAY_SECONDS &&
            entry.resetsAtMs !== undefined &&
            entry.resetsAtMs > now,
        )
        .sort((a, b) => (a.resetsAtMs ?? 0) - (b.resetsAtMs ?? 0))[0];
      if (window?.resetsAtMs === undefined || window.windowSeconds === undefined) continue;
      const remainingMs = window.resetsAtMs - now;
      dots.push({
        accountId: row.accountId,
        provider,
        name: nameOf(row),
        days: remainingMs / DAY_MS,
        weight: expiryWeight(window.windowSeconds, remainingMs / 1000),
      });
    }
  }
  return dots;
}
