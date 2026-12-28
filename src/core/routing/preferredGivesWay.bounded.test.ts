import type { QuotaSnapshotView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { type AccountPool, AccountSelector } from "./accountRouter";
import { PlacedWorkScores } from "./placedWork";

/**
 * The fork's rule that an allowance with anything left ranks by spend priority
 * alone (FORK.md, "Expiring allowance goes first"), against
 * upstream #921's give-way: for crew work a preferred allowance is never
 * "nearly spent", so it wins while it serves, whatever room the others have.
 *
 * A bounded check on the real selector (`AccountSelector`), over readings as
 * the sensor writes them and the app's own placed-work scores, with no work
 * placed: every combination of three accounts in the ten states below, with
 * no first mate's account or any of the three, on a provider that spreads
 * work and one with a single active account.
 */

const NOW = Date.parse("2026-12-03T12:00:00Z");
const HOUR = 3_600_000;
const ACCOUNTS = ["a", "b", "c"] as const;
const PREFERRED = "a";
const SPREAD = { provider: "anthropic-claude", row: "claude", model: "claude-opus-5-5" };
const ONE_ACTIVE = { provider: "google-antigravity", row: "antigravity", model: "gemini-3.1-pro" };

type State = {
  name: string;
  percent?: number;
  /** Hours to the five-hour window's reset: few leaves room, many has it run out first. */
  resetsIn?: number;
  heldSpent?: true;
  signedOut?: true;
  /** Whether it can take work at all: typed from the rule. */
  serves: boolean;
};
const STATES: readonly State[] = [
  { name: "0%", percent: 0, resetsIn: 1, serves: false },
  { name: "1%", percent: 1, resetsIn: 1, serves: true },
  { name: "10%", percent: 10, resetsIn: 1, serves: true },
  { name: "11%, runs out", percent: 11, resetsIn: 4, serves: true },
  { name: "11%, lasts", percent: 11, resetsIn: 0.25, serves: true },
  { name: "94%", percent: 94, resetsIn: 1, serves: true },
  { name: "94%, resetting now", percent: 94, resetsIn: 0, serves: true },
  { name: "no reading", serves: true },
  {
    name: "94% but held as spent",
    percent: 94,
    resetsIn: 1,
    heldSpent: true,
    serves: false,
  },
  {
    name: "94% but signed out",
    percent: 94,
    resetsIn: 1,
    signedOut: true,
    serves: false,
  },
];

type Case = Record<(typeof ACCOUNTS)[number], State>;

const database = freshDatabase();
const placedWork = new PlacedWorkScores(database);

function selectorOver(c: Case, on: typeof SPREAD, flagship: string | null, bands: Set<string>) {
  const snapshot: QuotaSnapshotView = {
    generatedAt: new Date(NOW).toISOString(),
    fetchedAt: NOW,
    providers: ACCOUNTS.flatMap((id) => {
      const { percent, resetsIn = 1 } = c[id];
      return percent === undefined
        ? []
        : [
            {
              provider: on.row,
              label: on.row,
              accountId: id,
              status: "ok" as const,
              stale: false,
              windows: [
                {
                  id: "five_hour",
                  label: "session",
                  percentRemaining: percent,
                  resetsAtMs: NOW + resetsIn * HOUR,
                  windowSeconds: 5 * 3600,
                },
              ],
            },
          ];
    }),
  };
  const pool: AccountPool = {
    list: () => ACCOUNTS.map((id) => ({ id, providerId: on.provider, label: id, enabled: true })),
    pinnedAccount: () => PREFERRED,
    connectedSync: (id) => !c[id as "a"].signedOut,
    withheldReason: () => undefined,
    markSelected: () => {},
    heldSpent: (id) => c[id as "a"].heldSpent === true,
  };
  const switches: boolean[] = [];
  const selector = new AccountSelector({
    pool,
    placedWork,
    onCrewPick: (pick) => switches.push(pick.passedOver !== undefined),
    quota: { latest: () => snapshot },
    flagshipAccountId: () => flagship,
    now: () => NOW,
    decisions: {
      recordAccount: (input) => {
        if (input.facts?.kind === "account-candidates")
          for (const fact of input.facts.candidates) if (fact.band) bands.add(fact.band);
        return 0;
      },
      latestRouting: () => undefined,
    },
  });
  return { selector, switches };
}

describe("a preferred account, across every bounded case", () => {
  it("wins crew work while it serves, however little is left", async () => {
    const bands = new Set<string>();
    let checked = 0;
    for (const a of STATES)
      for (const b of STATES)
        for (const third of STATES)
          for (const flagship of [null, ...ACCOUNTS]) {
            const c: Case = { a, b, c: third };
            const context = `${ACCOUNTS.map((id) => `${id}:${c[id].name}`).join(" ")} firstmate:${flagship}`;
            const { selector: spread, switches } = selectorOver(c, SPREAD, flagship, bands);
            const crew = { model: SPREAD.model };
            const start = await spread.pickForSpawn("task", SPREAD.provider, crew);
            start.record();
            start.selected();
            // The router ranks the provider on this answer, so it must be the start's own.
            const ranked = spread.crewAccount(SPREAD.provider, SPREAD.model);
            if (start.accountId) expect(ranked, `ranked ${context}`).toBe(start.accountId);
            // Activity's line rests on this: no switch is reported, as none happens.
            expect(switches, `switch ${context}`).toEqual(start.accountId ? [false] : []);
            if (a.serves) expect(start.accountId, `crew ${context}`).toBe(PREFERRED);
            else expect(start.accountId, `crew ${context}`).not.toBe(PREFERRED);

            const decision = (await spread.pickForSpawn("task", SPREAD.provider)).accountId;
            if (a.serves) expect(decision, `decision ${context}`).toBe(PREFERRED);

            const { selector: single } = selectorOver(c, ONE_ACTIVE, flagship, bands);
            const active = await single.pickForSpawn("task", ONE_ACTIVE.provider, {
              model: ONE_ACTIVE.model,
            });
            expect(active.accountId, `one active ${context}`).toBe(
              a.serves ? PREFERRED : undefined,
            );
            checked += 1;
          }
    expect(checked).toBe(10 ** 3 * 4);
    // The states reach the bands upstream would have given way to, and the spent one.
    expect([...bands]).toEqual(expect.arrayContaining(["room", "conserve", "near_floor"]));
  }, 60_000);
});
