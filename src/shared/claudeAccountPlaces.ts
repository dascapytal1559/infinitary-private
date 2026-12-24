import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";

/**
 * The number the app gives a Claude account: its place among the vault's
 * Claude accounts, in the order Settings lists them, paused ones counted.
 * The quota rows the panels read (`stampPanelAccountLabels`) name an account
 * by it, in the app language's digits.
 */
export function claudePlaceName(place: number): string {
  return m.accountsPanelPlace({ number: formatNumber(place + 1) });
}
