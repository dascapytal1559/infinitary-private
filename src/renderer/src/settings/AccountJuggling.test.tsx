import { curveCorners, curveTurns, jugglingDots } from "@shared/accountJuggling";
import type { AccountView } from "@shared/accounts";
import type { QuotaProviderView } from "@shared/quota";
import { FLAGSHIP_RESERVE_FLOOR_PERCENT } from "@shared/quotaSignals";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountJuggling } from "./AccountJuggling";
import { AccountRow } from "./AccountRow";
import { claudeNumberBeside } from "./SubscriptionsTab";

// The captain, SCR-386: the curve's turns are ×1, ×2 and ×10 at 7 days, 2 days
// and 24 hours, drawn from expiryWeight(), with a dot for each Claude account at
// its own reset. The readings are the three Claude accounts' seven-day windows as
// the app recorded them on Monday 14 December, 1:59 PM, in one routing decision.
const MEASURED_AT = 1_797_217_159_883;
const week = (resetsAtMs: number, percentRemaining: number) => ({
  id: "seven_day",
  label: "weekly",
  percentRemaining,
  resetsAtMs,
  windowSeconds: 604_800,
});
const RECORDED = [
  { id: "claude-a", email: "one@example.com", resetsAtMs: 1_797_386_400_415, left: 36 },
  { id: "claude-b", email: "two@example.com", resetsAtMs: 1_797_487_200_404, left: 61 },
  { id: "claude-c", email: "three@example.com", resetsAtMs: 1_797_220_800_404, left: 2 },
];
const rows: QuotaProviderView[] = RECORDED.map((entry) => ({
  provider: "claude",
  label: "Claude",
  status: "ok",
  stale: false,
  accountId: entry.id,
  windows: [week(entry.resetsAtMs, entry.left)],
}));
const accounts: AccountView[] = RECORDED.map((entry, index) => ({
  id: entry.id,
  providerId: "anthropic-claude",
  kind: "subscription_oauth",
  label: entry.email,
  enabled: true,
  connected: true,
  pinned: false,
  createdAt: index,
  ...(index === 0 ? { artifactAccount: true as const } : {}),
}));

describe("the scoring curve", () => {
  it("turns at 7 days, 2 days and 24 hours with ×1, ×2 and ×10", () => {
    expect(curveTurns()).toEqual([
      { days: 7, weight: 1 },
      { days: 2, weight: 2 },
      { days: 1, weight: 10 },
    ]);
    expect(curveCorners().at(-1)).toEqual({ days: 0, weight: 10 });
  });

  // Days left worked out by hand from the readings above: 1.9588, 3.1255 and
  // 0.0421. Two are on the steep line to ×10, one on the slow line to ×2.
  it("puts each recorded account at the weight its own reset earns", () => {
    const dots = jugglingDots(rows, MEASURED_AT, (row) => row.accountId ?? "");
    expect(dots.map((dot) => dot.accountId)).toEqual(["claude-a", "claude-b", "claude-c"]);
    expect(dots[0]?.days).toBeCloseTo(1.9588, 4);
    expect(dots[0]?.weight).toBeCloseTo(2.3296, 3);
    expect(dots[1]?.days).toBeCloseTo(3.1255, 4);
    expect(dots[1]?.weight).toBeCloseTo(1.7749, 3);
    expect(dots[2]?.days).toBeCloseTo(0.0421, 4);
    expect(dots[2]?.weight).toBe(10);
  });

  it("marks no dot for a provider with one account", () => {
    expect(jugglingDots(rows.slice(0, 1), MEASURED_AT, () => "x")).toEqual([]);
  });
});

describe("Account juggling", () => {
  const html = renderToStaticMarkup(
    <AccountJuggling accounts={accounts} rows={rows} now={MEASURED_AT} />,
  );

  it("draws the turns and a dot for each account, named by number, never by email", () => {
    for (const turn of ["×1", "×2", "×10"]) expect(html).toContain(`data-curve-turn="${turn}"`);
    expect(html).toContain("×2.33");
    expect(html).toContain("×1.77");
    expect(html).toContain("Account 3");
    expect(html).not.toContain("example.com");
    expect(html.match(/data-curve-dot=/g)).toHaveLength(3);
  });

  it("reads the reserve and the artifact account from where they are kept", () => {
    expect(html).toContain(`First mate&#x27;s account reserves ${FLAGSHIP_RESERVE_FLOOR_PERCENT}%`);
    expect(html).toContain("Claude artifacts on Account 1");
  });

  it("names the artifact account by its saved place, not the first listed", () => {
    const moved = accounts.map((account, index) =>
      index === 2
        ? { ...account, artifactAccount: true as const }
        : { ...account, artifactAccount: undefined },
    );
    expect(
      renderToStaticMarkup(<AccountJuggling accounts={moved} rows={rows} now={MEASURED_AT} />),
    ).toContain("Claude artifacts on Account 3");
  });
});

describe("one number for each Claude account on every page", () => {
  const numberOnSubscriptions = (account: AccountView) =>
    claudeNumberBeside(accounts)(account).claudeNumber;

  it("gives Account juggling and AI subscriptions the same number (the panels' rows: panelAccountLabels.test.ts)", () => {
    for (const [index, account] of accounts.entries()) {
      const number = `Account ${index + 1}`;
      expect(numberOnSubscriptions(account)).toBe(number);
      expect(
        renderToStaticMarkup(<AccountJuggling accounts={accounts} rows={rows} now={MEASURED_AT} />),
      ).toContain(`>${number}</text>`);
    }
  });

  it("counts a paused account's place, and numbers nothing beside a lone account", () => {
    const paused = accounts.map((account, index) => ({ ...account, enabled: index !== 0 }));
    expect(claudeNumberBeside(paused)(paused[1] as AccountView).claudeNumber).toBe("Account 2");
    expect(claudeNumberBeside(accounts.slice(0, 1))(accounts[0] as AccountView)).toEqual({});
  });

  it("shows the number beside the email in a row", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <AccountRow
        account={accounts[1] as AccountView}
        providerName="Claude"
        {...claudeNumberBeside(accounts)(accounts[1] as AccountView)}
        isFlagship={false}
        hasModels={false}
        renaming={false}
        signingIn={false}
        refreshing={false}
        onStartRename={noop}
        onRename={noop}
        onCancelRename={noop}
        onTogglePin={noop}
        onSetEnabled={noop}
        onDisconnect={noop}
        onSignIn={noop}
        onShowModels={noop}
        onResetSlots={noop}
      />,
    );
    expect(html).toContain("two@example.com");
    expect(html).toMatch(/data-account-number=""[^>]*>Account 2</);
  });
});
