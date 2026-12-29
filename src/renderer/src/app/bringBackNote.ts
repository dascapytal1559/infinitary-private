import * as m from "@shared/i18n/messages.generated";
import { changesOff } from "../devices/viewWords";
import { openCardJustRaised } from "./cardsReadAgain";
import { useShellStore } from "./store";

/**
 * Bringing back a note closed with Got it (docs/composer.md, "Bringing back
 * a note"): the one request the revert icon, the closed note's button and
 * the command all send.
 */

/** Brings the note back and shows it; answers why it stays closed, or null once it is up. */
export async function bringBackNote(cardId: string): Promise<string | null> {
  const { getState } = useShellStore;
  if (changesOff(getState().thisMac)) return null;
  const result = await window.infinitary.cards.bringBack(cardId).catch(() => null);
  if (!result?.card) return result?.refusal ?? m.cardBringBackFailed();
  await openCardJustRaised(getState, result.card);
  // The live card stands where its closed copy did.
  getState().closePastCard(cardId);
  return null;
}

/** The revert icon and the command, which have no line of their own: a note that stays closed says why under the message box. */
export async function revertGotIt(cardId: string): Promise<void> {
  const words = await bringBackNote(cardId);
  if (words) useShellStore.getState().showComposerNotice({ words });
}
