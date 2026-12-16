import type { StripRound } from "@shared/conversation";
import { LAST_TURN_LANE, LAST_TURN_ROUND, lastTurnLane } from "./promptGeometry";
import { stripRoundHeight } from "./strip";

/**
 * The lines and the room of the strip's rounds (docs/composer.md "The last
 * turn", "What shows" and "Room"): while no card is up, the newest message
 * takes up to five lines in the room two one-line rounds take, so nothing on
 * Home moves as its words change.
 */

/** One line of the strip's type (lastTurn.css). */
const LINE = 18;
/** The most lines the newest round's captain's words take, and the most its words and reply take together. */
export const YOU_LINES = 2;
const ROUND_LINES = 5;

/** The most lines the reply takes under captain's words drawn on `you` lines. */
export function replyLineLimit(you: number): number {
  return ROUND_LINES - you;
}

/** A message round's height with its words and reply on these many lines. */
export function messageRoundHeight(you: number, reply: number): number {
  return LAST_TURN_ROUND + LINE * (you + reply - 2);
}

/** The room the strip takes above the input, gaps included, for the rounds it shows. */
export function stripLane(rounds: readonly StripRound[], cardUp: boolean): number {
  if (!cardUp && rounds.at(-1)?.kind === "message") return LAST_TURN_LANE;
  return lastTurnLane(rounds.map(stripRoundHeight));
}

/** Whether the older round still draws above the newest one in the strip's room. */
export function olderFits(lane: number, older: number, newest: number): boolean {
  return lastTurnLane([older, newest]) <= lane;
}
