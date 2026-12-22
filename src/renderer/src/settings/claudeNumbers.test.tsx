import type { AccountView } from "@shared/accounts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountRow } from "./AccountRow";
import { claudeNumberBeside } from "./SubscriptionsTab";

// The captain, SCR-386: each Claude account is named Account 1, 2, 3 by its
// place in the vault's list, the same on AI subscriptions and the panels' rows.
const RECORDED = [
  { id: "claude-a", email: "one@example.com" },
  { id: "claude-b", email: "two@example.com" },
  { id: "claude-c", email: "three@example.com" },
];
const accounts: AccountView[] = RECORDED.map((entry, index) => ({
  id: entry.id,
  providerId: "anthropic-claude",
  kind: "subscription_oauth",
  label: entry.email,
  enabled: true,
  connected: true,
  pinned: false,
  createdAt: index,
}));

describe("one number for each Claude account on every page", () => {
  const numberOnSubscriptions = (account: AccountView) =>
    claudeNumberBeside(accounts)(account).claudeNumber;

  it("gives each Claude account its place as the number (the panels' rows: panelAccountLabels.test.ts)", () => {
    for (const [index, account] of accounts.entries())
      expect(numberOnSubscriptions(account)).toBe(`Account ${index + 1}`);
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
