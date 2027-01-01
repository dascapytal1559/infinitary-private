import { ReadRound } from "../plugins/reads/oneTime";
import { firstReads } from "./firstReads";
import { askingFor, homeCardsOf } from "./predictedCards";
import { pressesSoFar } from "./presses";
import type { ShellGet } from "./store";

/**
 * Reads the cards again and applies them, unless a push replaced the stack
 * while the read was out: that push is newer. `settled` runs in the same
 * callback, so what it sets lands in the same render as the cards. The
 * answer waits where a saved project focus still needs the board to say
 * which of the cards it holds back (`FirstReads.cardsTurn`). False
 * when the read was left out: the stack may then still lack a card it named.
 */
export function readCardsAgain(
  get: ShellGet,
  settled?: () => void,
  round = new ReadRound(),
): Promise<boolean> {
  const stackAtRead = homeCardsOf(get());
  const reading = askingFor("cards");
  return round
    .ask("inf:cards:list", [], async () => {
      const cards = await window.infinitary.cards.list();
      await firstReads.cardsTurn();
      return cards;
    })
    .then((cards) => {
      const applies = homeCardsOf(get()) === stackAtRead;
      if (applies) get().applyCards(cards, reading);
      else get().noteReading(reading, { cards });
      settled?.();
      return applies;
    });
}

/**
 * Brings a card to the front that this window may not hold yet: the answer
 * to the press that raised it, or the click on its notification, can come
 * before the card does, so the cards are read again first. A read left out
 * for a stack that changed meanwhile is asked again: a push sent before the
 * card was raised can land after the press's answer, as can this window's own
 * redraw, and neither holds the card. False when the owner's list lacks it.
 */
export async function openCardJustRaised(get: ShellGet, cardId: string): Promise<boolean> {
  const since = pressesSoFar();
  let read = false;
  while (!get().focusCard(cardId, since)) {
    if (read) return false;
    read = await readCardsAgain(get);
  }
  return true;
}
