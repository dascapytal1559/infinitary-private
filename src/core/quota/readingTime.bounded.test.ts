import { readFileSync } from "node:fs";
import { panelQuotaSnapshot } from "@shared/panelQuota";
import { describe, expect, it } from "vitest";
import { AntigravityAllowance } from "../antigravity/antigravityUsage";
import { parseUsageReport } from "../antigravity/usageReport";
import { openInMemoryDatabase } from "../storage/db";
import { createQuotaFetcher } from "./fetchQuota";
import { PushedQuotaStore, pushedProviderViews } from "./pushedQuota";
import { QuotaService } from "./quotaService";

// Intent: the captain's ask of 2026-12-14, after a panel drew an old Antigravity reading with
// no age: a carried-forward reading keeps its original time as `measuredAt` in `quota.snapshot`,
// never the fetch's. Narrowed to that by INF-589's row 55, which left the published views
// (`v_quota_windows_v1`) as upstream has them. The rule, in one sentence: whatever order good
// readings, failed ones, waits and restarts come in, the snapshot dates an allowance by its last
// good reading.
//
// Both kinds of reading are driven: Antigravity's, which its own program reports, and Codex's,
// which the sensor asks for on every refresh.

const MINUTE = 60_000;
const START = Date.parse("2026-11-13T04:00:00Z");

const USAGE_REPORT = readFileSync("tests/fixtures/antigravity/usage-report.json", "utf8");
/** A Pro plan's answer from Codex's usage endpoint. */
const CODEX_ANSWER = {
  plan_type: "pro",
  rate_limit: {
    allowed: true,
    limit_reached: false,
    primary_window: {
      used_percent: 3,
      limit_window_seconds: 604_800,
      reset_after_seconds: 518_400,
    },
    secondary_window: null,
  },
};

const EVENTS = ["good reading", "failed reading", "31 minutes pass", "restart"] as const;
type Event = (typeof EVENTS)[number];
type Provider = "antigravity" | "codex";

/** One install: its database outlives a restart, everything in memory does not. */
function install() {
  const db = openInMemoryDatabase();
  let now = START;
  let answering = true;
  let allowance: AntigravityAllowance;
  let quota: QuotaService;

  const boot = () => {
    const pushed = new PushedQuotaStore(db);
    allowance = new AntigravityAllowance({
      accounts: () => [{ id: "acct_agy", enabled: true, signedOut: false }],
      record: (accountId, windows) => pushed.replace(accountId, windows),
      read: async () => {
        const windows = answering ? parseUsageReport(USAGE_REPORT, now) : undefined;
        return windows ? { status: "ok", windows } : { status: "unreadable", detail: "exit 1" };
      },
      now: () => now,
    });
    quota = new QuotaService({
      db,
      broadcast: () => {},
      now: () => now,
      refresh: createQuotaFetcher({
        auth: {
          accounts: () => [
            {
              accountId: "acct_codex",
              accountLabel: "Personal",
              quotaId: "codex",
              piId: "openai-codex",
              providerLabel: "Codex",
            },
          ],
          resolve: async () => ({ apiKey: "access", usingOAuth: true }),
        },
        http: async () => (answering ? { status: 200, json: CODEX_ANSWER } : { status: 503 }),
        models: () => [],
        now: () => now,
        pushed: (at) =>
          pushedProviderViews(
            [
              {
                accountId: "acct_agy",
                accountLabel: "Personal",
                quotaId: "antigravity",
                providerLabel: "Antigravity",
              },
            ],
            (id) => pushed.windowsFor(id),
            at,
          ),
      }),
    });
  };

  const read = async (answers: boolean) => {
    answering = answers;
    await allowance.onPress();
    await quota.refresh("demand");
  };

  return {
    /** Starts over as an install nothing was ever read on. */
    empty() {
      db.exec("DELETE FROM quota_snapshots; DELETE FROM pushed_quota;");
      now = START;
      boot();
    },
    async apply(event: Event) {
      now += MINUTE;
      if (event === "good reading") await read(true);
      else if (event === "failed reading") await read(false);
      else if (event === "restart") boot();
      else {
        // The regular refresh on the way: it asks Antigravity nothing, and Codex is unreachable.
        now += 30 * MINUTE;
        answering = false;
        await quota.refresh("interval");
      }
      return now;
    },
    /** What the snapshot a panel reads says of the provider's allowance, stale rows and fresh. */
    reads(provider: Provider) {
      const row = panelQuotaSnapshot(quota.latest() ?? null)?.providers.find(
        (candidate) => candidate.provider === provider,
      );
      return {
        hasReading: (row?.windows.length ?? 0) > 0,
        stale: row?.stale,
        measuredAt: row?.measuredAt,
      };
    },
  };
}

/** Every sequence of `length` events. */
function sequences(length: number): Event[][] {
  if (length === 0) return [[]];
  return sequences(length - 1).flatMap((rest) => EVENTS.map((event) => [...rest, event]));
}

describe("when an allowance reading was taken", () => {
  it("is the good reading's own time in the snapshot after a refresh that failed", async () => {
    const app = install();
    app.empty();
    await app.apply("good reading");
    await app.apply("31 minutes pass");
    await app.apply("failed reading");

    const readAt = Date.parse("2026-11-13T04:01:00Z");
    for (const provider of ["antigravity", "codex"] as const) {
      expect(app.reads(provider)).toEqual({
        hasReading: true,
        stale: true,
        measuredAt: readAt,
      });
    }
  });

  it("is never the fetch's, in any order of five readings, failures, waits and restarts (bounded check)", async () => {
    const app = install();
    const wrong: string[] = [];
    let cases = 0;
    let dated = 0;
    for (const events of sequences(5)) {
      cases++;
      const last: Record<Provider, number | undefined> = {
        antigravity: undefined,
        codex: undefined,
      };
      app.empty();
      for (const [index, event] of events.entries()) {
        const now = await app.apply(event);
        if (event === "good reading") {
          last.antigravity = now;
          last.codex = now;
        }
        for (const provider of ["antigravity", "codex"] as const) {
          const said = app.reads(provider);
          const at = last[provider];
          if (at === undefined) {
            if (said.hasReading || said.measuredAt !== undefined)
              wrong.push(`${events.slice(0, index + 1)}: ${provider} has a reading`);
            continue;
          }
          dated++;
          if (!said.hasReading || said.measuredAt !== at)
            wrong.push(
              `${events.slice(0, index + 1)}: ${provider} read at ${at}, quota.snapshot says ${said.measuredAt}`,
            );
        }
      }
    }
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(cases).toBe(1_024);
    expect(dated).toBeGreaterThan(0);
  }, 60_000);
});
