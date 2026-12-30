/**
 * Which presses of Got it offer their revert icon, and until when: the
 * approved plan's "for one minute after Got it" and "each press keeps its own
 * minute, even when it is no longer the newest" (docs/composer.md, "Bringing
 * back a note"). The minute itself is `NOTE_UNDO_WINDOW_MS`.
 */
import { type ConversationRound, stripRounds } from "@shared/conversation";
import { NOTE_UNDO_WINDOW_MS } from "@shared/noteReturn";
import { describe, expect, it } from "vitest";
import { newestNoteToRevert, nextRevertEnd, noteOnRow, noteToRevert } from "./gotItMinute";

const PRESSED = Date.UTC(2026, 11, 28, 10, 0);

const press = (
  card: string,
  at: number,
  more: Partial<Extract<ConversationRound, { kind: "choice" }>> = {},
): ConversationRound => ({
  kind: "choice",
  id: `press-${card}-${at}`,
  at,
  card: { id: card, title: "The meter reads kilowatt hours", presentation: "note" },
  label: "Got it",
  bringBack: true,
  ...more,
});

describe("the revert icon beside a press of Got it", () => {
  it("stands for the press's own minute and is gone after it", () => {
    const round = press("meter", PRESSED);
    expect(noteToRevert(round, PRESSED + NOTE_UNDO_WINDOW_MS)).toBe("meter");
    expect(noteToRevert(round, PRESSED + NOTE_UNDO_WINDOW_MS + 1)).toBeUndefined();
  });

  it("stands beside no press the home does not offer: a decision's choice, Done, or a press already reversed", () => {
    const { bringBack: _bringBack, ...choice } = press("meter", PRESSED) as Extract<
      ConversationRound,
      { kind: "choice" }
    >;
    expect(noteToRevert(choice, PRESSED)).toBeUndefined();
    expect(noteToRevert({ ...choice, takenBack: true }, PRESSED)).toBeUndefined();
  });

  it("keeps an older press's minute when a newer one follows, and the command takes the newest", () => {
    const older = press("meter", PRESSED);
    const newer = press("photos", PRESSED + 20_000);
    const rounds = [newer, older];
    const at = PRESSED + 30_000;
    expect(rounds.map((round) => noteToRevert(round, at))).toEqual(["photos", "meter"]);
    expect(newestNoteToRevert(rounds, at)).toBe("photos");
    // The older press ends first, 30 seconds on; the newer 20 seconds after that.
    expect(nextRevertEnd(rounds, at)).toBe(30_001);
    expect(nextRevertEnd(rounds, at + 30_001)).toBe(20_000);
    expect(newestNoteToRevert(rounds, at + 60_000)).toBeUndefined();
    expect(nextRevertEnd(rounds, at + 60_000)).toBeNull();
  });
});

/**
 * The approved plan's "the revert icon beside the newest Got it round above
 * the message box", which words sent with the press took the place of while a
 * card was on screen. Fixture: the rounds the core saves for such a press, the
 * words two milliseconds after it.
 */
describe("the revert icon while a card on screen leaves one row", () => {
  const words = (card: string, more: Partial<Extract<ConversationRound, { kind: "reply" }>> = {}) =>
    ({
      kind: "reply",
      id: `words-${card}`,
      at: PRESSED + 2,
      card: { id: card, title: "The meter reads kilowatt hours", presentation: "note" },
      you: "Thanks, I will tell the electrician.",
      answer: null,
      ...more,
    }) satisfies ConversationRound;
  /** The note on the one row a card leaves, from the page's rounds, newest first. */
  const onRow = (rounds: ConversationRound[], now = PRESSED + 1_000) => {
    const strip = stripRounds({ turn: null, seq: 0, page: { rounds, seq: 0 }, limit: 2 });
    return noteOnRow(strip.at(-1) as (typeof strip)[number], strip.at(-2), now);
  };

  it("stands on the row of the words the press sent, for the press's own minute", () => {
    const rounds = [words("meter"), press("meter", PRESSED)];
    expect(onRow(rounds, PRESSED + NOTE_UNDO_WINDOW_MS)).toBe("meter");
    expect(onRow(rounds, PRESSED + NOTE_UNDO_WINDOW_MS + 1)).toBeUndefined();
  });

  it("stands on the words' row when they are also a message to the first mate", () => {
    expect(onRow([words("meter", { reply: null }), press("meter", PRESSED)])).toBe("meter");
  });

  it("stands on no row of other words: another card's, a message's, or a returned note's", () => {
    const message: ConversationRound = {
      kind: "message",
      id: "asked",
      at: PRESSED + 2,
      you: "What is waiting?",
      reply: null,
    };
    expect(onRow([words("photos"), press("meter", PRESSED)])).toBeUndefined();
    expect(onRow([message, press("meter", PRESSED)])).toBeUndefined();
    const { bringBack: _bringBack, ...returned } = press("meter", PRESSED) as Extract<
      ConversationRound,
      { kind: "choice" }
    >;
    expect(onRow([words("meter"), { ...returned, takenBack: true }])).toBeUndefined();
  });

  it("stands beside the press alone while both rows show", () => {
    const strip = stripRounds({
      turn: null,
      seq: 0,
      page: { rounds: [words("meter"), press("meter", PRESSED)], seq: 0 },
      limit: 2,
    });
    expect(strip.map((row) => noteOnRow(row, undefined, PRESSED + 1_000))).toEqual([
      "meter",
      undefined,
    ]);
  });
});
