import type { AccountView } from "@shared/accounts";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { PanelSignInName } from "@shared/panelSignIns";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";

/**
 * The number the app gives a Claude account: its place among the vault's
 * Claude accounts, in the order Settings lists them, paused ones counted.
 * The quota rows the panels read (`stampPanelAccountLabels`) name an account
 * by it, in the app language's digits.
 */
export function claudePlaceName(place: number): string {
  return m.accountsPanelPlace({ number: formatNumber(place + 1) });
}

/**
 * The name `names` (`QuotaSnapshotView.panelSignInNames`) gives a Claude
 * account by its email. A list looks its rows up here rather than count them:
 * a work computer's own list cannot say which numbers other computers took.
 */
export function claudeAccountName(
  account: Pick<AccountView, "providerId" | "label" | "identity">,
  names: readonly PanelSignInName[] | undefined,
): string | undefined {
  if (account.providerId !== CLAUDE_PROVIDER_ID) return undefined;
  const signIns = [account.label, account.identity].map((text) => text?.toLowerCase());
  return names?.find(({ signIn }) => signIns.includes(signIn.toLowerCase()))?.name;
}
