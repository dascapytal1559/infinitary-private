import { quotaSavedResetsViewSchema } from "@shared/quota";
import { expect, it } from "vitest";
import type { QuotaHttp, QuotaResponse } from "../http";
import { fetchCodexQuota } from "./codex";

// The approved Intelligence panel needs dates only for held resets. Payloads follow
// openai/codex's backend-client rate_limit_resets_tests, including nullable expires_at.
const usage = (count?: number) => ({
  plan_type: "pro",
  rate_limit: { primary_window: { used_percent: 88, limit_window_seconds: 604800 } },
  rate_limit_reset_credits: { available_count: count, applicable_available_count: 0 },
});
const available = {
  id: "credit-1",
  reset_type: "codex_rate_limits",
  status: "available",
  expires_at: "2027-01-14T04:10:00Z",
};

async function read(count: number | undefined, details: () => QuotaResponse) {
  const calls: Parameters<QuotaHttp>[] = [];
  const http: QuotaHttp = async (url, init) => {
    calls.push([url, init]);
    return calls.length === 1 ? { status: 200, json: usage(count) } : details();
  };
  const outcome = await fetchCodexQuota(
    http,
    { usingOAuth: true, apiKey: "fixture" },
    Date.UTC(2026, 11, 30),
  );
  return { calls, outcome };
}

it("gets only available resets on the usage account, soonest first, with no ids or profile data", async () => {
  const { calls, outcome } = await read(3, () => ({
    status: 200,
    json: {
      credits: [
        { ...available, id: "credit-2", expires_at: null },
        { ...available, id: "credit-3", status: "redeemed" },
        { ...available, id: "credit-4", expires_at: "2027-01-28T09:00:00Z" },
        { ...available, profile_user_id: "@friend" },
      ],
    },
  }));
  expect(calls).toHaveLength(2);
  expect(calls[1]?.[0]).toBe("https://chatgpt.com/backend-api/wham/rate-limit-reset-credits");
  expect(calls[1]?.[1].method ?? "GET").toBe("GET");
  expect(calls[1]?.[1].headers).toEqual(calls[0]?.[1].headers);
  const expected = {
    available: 3,
    applicable: 0,
    details: [
      { type: "codex_rate_limits", expiresAtMs: Date.UTC(2027, 0, 14, 4, 10) },
      { type: "codex_rate_limits", expiresAtMs: Date.UTC(2027, 0, 28, 9) },
      { type: "codex_rate_limits", expiresAtMs: null },
    ],
  };
  expect(outcome.savedResets).toEqual(expected);
  expect(quotaSavedResetsViewSchema.parse(outcome.savedResets)).toEqual(expected);
});

it("skips the extra read at zero and unknown, and keeps the quota if dates fail or disagree", async () => {
  for (const count of [0, undefined]) {
    expect((await read(count, () => ({ status: 500 }))).calls).toHaveLength(1);
  }
  for (const details of [
    () => {
      throw new Error("offline");
    },
    () => ({ status: 403 }),
    () => ({ status: 200, json: { credits: [] } }),
    () => ({ status: 200, json: { credits: [{ ...available, expires_at: "invalid" }] } }),
  ]) {
    const { calls, outcome } = await read(1, details);
    expect(calls).toHaveLength(2);
    expect(outcome).toMatchObject({ status: "ok", windows: [{ percentRemaining: 12 }] });
    expect(outcome.savedResets).toEqual({ available: 1, applicable: 0 });
  }
});
