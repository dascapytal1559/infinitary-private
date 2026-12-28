import { ReadRound } from "../plugins/reads/oneTime";
import type { ShellGet } from "./store";

/**
 * Reads the cards again and applies them, unless a push replaced the stack
 * while the read was out: that push is newer. `settled` runs in the same
 * callback, so what it sets lands in the same render as the cards. False
 * when the read was left out: the stack may then still lack a card it named.
 */
export function readCardsAgain(
  get: ShellGet,
  settled?: () => void,
  round = new ReadRound(),
): Promise<boolean> {
  const stackAtRead = get().cards;
  return round
    .ask("inf:cards:list", [], () => window.infinitary.cards.list())
    .then((cards) => {
      const applies = get().cards === stackAtRead;
      if (applies) get().applyCards(cards);
      settled?.();
      return applies;
    });
}
