/**
 * Which presses of Got it offer their revert icon, and until when: the
 * approved plan's "for one minute after Got it" and "each press keeps its own
 * minute, even when it is no longer the newest" (docs/composer.md, "Bringing
 * back a note"). The minute itself is `NOTE_UNDO_WINDOW_MS`.
 */
import type { ConversationRound } from "@shared/conversation";
import { NOTE_UNDO_WINDOW_MS } from "@shared/noteReturn";
import { describe, expect, it } from "vitest";
import { newestNoteToRevert, nextRevertEnd, noteToRevert } from "./bringBackNote";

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
