import type { Card } from "./cards";

/**
 * Presses and section moves must match the offer and opening the voice
 * read, plus the ending when only Close remains.
 */
export function cardVersionOf(
  card: Pick<Card, "offerId" | "lifecycleId" | "ended">,
): string | undefined {
  if (!card.offerId && !card.lifecycleId && !card.ended) return undefined;
  // A late Got it must not press Close: both use the same button id and offer.
  return `${card.offerId ?? ""}/${card.lifecycleId ?? ""}${card.ended ? `/ended-${card.ended.at}` : ""}`;
}
