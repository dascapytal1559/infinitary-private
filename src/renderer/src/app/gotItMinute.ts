import type { ConversationRound } from "@shared/conversation";
import { NOTE_UNDO_WINDOW_MS } from "@shared/noteReturn";
import { useEffect, useState } from "react";
import type { ShownRound } from "./strip";

/**
 * Which presses of Got it offer their revert icon, and until when
 * (docs/composer.md, "Bringing back a note"); `bringBackNote.ts` sends the
 * request. These read no window state, as `takeBack.ts` for a message.
 */

/** A press of Got it that still keeps its note closed, from the strip or the conversation. */
type GotItRound = { at: number; card: { id: string } };

function gotIt(round: ConversationRound | ShownRound): GotItRound | null {
  return round.kind === "choice" && round.bringBack && round.at !== undefined && round.card
    ? { at: round.at, card: round.card }
    : null;
}

/** The note this press closed, while the press is inside its own minute. */
export function noteToRevert(
  round: ConversationRound | ShownRound,
  now: number,
): string | undefined {
  const press = gotIt(round);
  return press && now - press.at <= NOTE_UNDO_WINDOW_MS ? press.card.id : undefined;
}

/**
 * The note whose revert icon stands on a strip row; `hidden` is the round
 * just before it that a card on screen leaves out. Words sent with Got it
 * are saved as a round after their press, and a closed note takes no other
 * line, so words following the press that still keeps their note closed
 * went with it.
 */
export function noteOnRow(
  row: ShownRound,
  hidden: ShownRound | undefined,
  now: number,
): string | undefined {
  const own = noteToRevert(row, now);
  if (own || !hidden || row.kind === "turn") return own;
  const sentWith = noteToRevert(hidden, now);
  return sentWith === row.card?.id ? sentWith : undefined;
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
