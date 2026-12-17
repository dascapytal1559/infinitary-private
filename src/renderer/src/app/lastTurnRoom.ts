import type { StripRound } from "@shared/conversation";
import {
  LAST_TURN_GAP,
  LAST_TURN_LANE,
  LAST_TURN_ROUND,
  lastTurnLane,
  promptShellMax,
} from "./promptGeometry";
import { stripRoundHeight } from "./strip";

/**
 * The room of the strip's rounds (docs/composer.md "The last turn", "What
 * shows" and "Room"): the newest message shows whole and the strip grows
 * upward with its lines, never under the room two one-line rounds take while
 * no card is up. Past a quarter of the window's height the exchange scrolls.
 */

/** One line of the strip's type (lastTurn.css). */
const LINE = 18;
/** More lines than any message has: a wrapped node holds all its words. */
export const ALL_LINES = 1000;
/** The fewest lines the exchange may be held to: one each. */
const LEAST_LINES = 2;

/**
 * The input shell's height with 3 typed lines (the composer's own heights,
 * docs/composer.md "Growth and reflow"): the message box keeps that much
 * room at the smallest window whatever the exchange above it needs.
 */
const THREE_LINES_SHELL = 140;
/** The stage's own air above the input that the lane's rise does not take (`lastTurnRise`). */
const STAGE_AIR = 32;

/**
 * The tallest the newest exchange stands in a window `windowHeight` tall: a
 * quarter of it, rounded down to whole lines, and never so tall that the
 * message box loses room for 3 typed lines, so the card and the box keep
 * their room.
 */
export function exchangeMost(windowHeight: number): number {
  const boxRoom = promptShellMax(windowHeight) - THREE_LINES_SHELL + STAGE_AIR - LAST_TURN_GAP;
  const room = Math.min(windowHeight / 4, boxRoom);
  const lines = Math.floor((room - LAST_TURN_ROUND + 2 * LINE) / LINE);
  return messageRoundHeight(1, Math.max(LEAST_LINES, lines) - 1);
}

/** A message round's height with its words and reply on these many lines. */
export function messageRoundHeight(you: number, reply: number): number {
  return LAST_TURN_ROUND + LINE * (you + reply - 2);
}

/** The facts the strip's room reads besides the rounds it shows. */
export type StripRoom = {
  cardUp: boolean;
  minimized: boolean;
  /** The newest message round's height with every line shown. */
  newest: number;
  windowHeight: number;
};

/**
 * The room the strip takes above the input, gaps included, for the rounds it
 * shows (the newest alone while a card is up or it is minimized). A message
 * newest takes its own height up to `exchangeMost`, and with no card up and
 * not minimized never less than the room of two one-line rounds.
 */
export function stripLane(rounds: readonly StripRound[], room: StripRoom): number {
  if (room.minimized || rounds.at(-1)?.kind !== "message")
    return lastTurnLane(rounds.map(stripRoundHeight));
  const lane = lastTurnLane([Math.min(room.newest, exchangeMost(room.windowHeight))]);
  return room.cardUp ? lane : Math.max(LAST_TURN_LANE, lane);
}

/** Whether the older round still draws above the newest one in the strip's room. */
export function olderFits(lane: number, older: number, newest: number): boolean {
  return lastTurnLane([older, newest]) <= lane;
}
