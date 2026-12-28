import type { ConversationRound, StripRound } from "@shared/conversation";
import * as m from "@shared/i18n/messages.generated";
import { NOTE_UNDO_WINDOW_MS } from "@shared/noteReturn";
import { useEffect, useState } from "react";
import { changesOff } from "../devices/viewWords";
import { openCardJustRaised } from "./stackActions";
import { useShellStore } from "./store";

/**
 * Bringing back a note closed with Got it (docs/composer.md, "Bringing back
 * a note"): which presses offer their revert icon, until when, and the one
 * request the icon, the closed note's button and the command all send.
 */

/** A press of Got it that still keeps its note closed, from the strip or the conversation. */
type GotItRound = { at: number; card: { id: string } };

function gotIt(round: ConversationRound | StripRound): GotItRound | null {
  return round.kind === "choice" && round.bringBack && round.at !== undefined && round.card
    ? { at: round.at, card: round.card }
    : null;
}

/** The note this press closed, while the press is inside its own minute. */
export function noteToRevert(
  round: ConversationRound | StripRound,
  now: number,
): string | undefined {
  const press = gotIt(round);
  return press && now - press.at <= NOTE_UNDO_WINDOW_MS ? press.card.id : undefined;
}

/** The note of the newest press inside its minute, which the command names; `rounds` newest first. */
export function newestNoteToRevert(
  rounds: readonly ConversationRound[],
  now: number,
): string | undefined {
  for (const round of rounds) {
    const cardId = noteToRevert(round, now);
    if (cardId) return cardId;
  }
  return undefined;
}

/** How long until the next of these presses leaves its minute, in ms; null when none is inside one. */
export function nextRevertEnd(rounds: readonly ConversationRound[], now: number): number | null {
  const ends = rounds.flatMap((round) => {
    const press = gotIt(round);
    return press && now - press.at <= NOTE_UNDO_WINDOW_MS
      ? [press.at + NOTE_UNDO_WINDOW_MS - now + 1]
      : [];
  });
  return ends.length > 0 ? Math.min(...ends) : null;
}

/** Draws again as each press leaves its minute, so its icon goes then. */
export function useRevertEnds(rounds: readonly ConversationRound[] | undefined): void {
  const [ended, setEnded] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the next minute is waited for once one ends
  useEffect(() => {
    const wait = nextRevertEnd(rounds ?? [], Date.now());
    if (wait === null) return;
    const id = window.setTimeout(() => setEnded((count) => count + 1), wait);
    return () => window.clearTimeout(id);
  }, [rounds, ended]);
}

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

/** The revert icon and the command, which have no line of their own: a note that stays closed says so under the message box. */
export async function revertGotIt(cardId: string): Promise<void> {
  if (await bringBackNote(cardId)) useShellStore.getState().showComposerNotice("note-not-returned");
}
