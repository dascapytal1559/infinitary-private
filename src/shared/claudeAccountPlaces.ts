import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";

/**
 * The number the app gives a Claude account: its place among the vault's
 * Claude accounts, in the order Settings lists them, paused ones counted.
 * The quota rows the panels read (`stampPanelAccountLabels`) and the emails in
 * AI subscriptions both name an account by it, so the pages agree.
 */
export function claudePlaceName(place: number): string {
  return m.accountsPanelPlace({ number: formatNumber(place + 1) });
}

/** The name of each Claude account of `accounts` (the vault's list order), by account id. */
export function claudeAccountNames(
  accounts: readonly { id: string; providerId: string }[],
): Map<string, string> {
  const names = new Map<string, string>();
  for (const account of accounts.filter((entry) => entry.providerId === CLAUDE_PROVIDER_ID))
    names.set(account.id, claudePlaceName(names.size));
  return names;
}
