import type { StripRound } from "@shared/conversation";
import { describe, expect, it } from "vitest";
import { exchangeMost, messageRoundHeight, olderFits, stripLane } from "./lastTurnRoom";

/**
 * Intent: the captain's ask, "Where was that task to render the last message
 * from first mate and the last message from me", answered by INF-271's
 * approved plan (docs/composer.md "The last turn", "Room"): the newest
 * exchange shows whole with a card up or not, the lane is never under 108 px
 * with no card up, and past a quarter of the window's height, rounded down to
 * whole lines, it scrolls. Heights are lastTurn.css's: a 44 px round, 18 px a
 * line more, 10 px between rounds.
 */

const message: StripRound = { kind: "message", key: "m:1", round: { you: "a", reply: null } };
const press: StripRound = { kind: "choice", key: "c:1", label: "Use bars" };
const room = (more: Partial<Parameters<typeof stripLane>[1]> = {}) => ({
  cardUp: false,
  minimized: false,
  newest: 44,
  windowHeight: 800,
  ...more,
});

describe("the strip's room for whole messages", () => {
  it("holds the exchange to a quarter of the window, in whole lines", () => {
    // 1200 x 800: a quarter is 200 px, which holds 10 lines (188 px).
    expect(exchangeMost(800)).toBe(188);
    expect(messageRoundHeight(1, 9)).toBe(188);
    // 960 x 640: a quarter holds 8 lines, but the box keeps 3 typed lines
    // (140 px of the 216 px it may grow to), which leaves 5 lines (98 px).
    expect(exchangeMost(640)).toBe(98);
    // A window too short for two lines still shows one line each.
    expect(exchangeMost(100)).toBe(44);
  });

  it("keeps 108 px for a short newest message with no card up, as two one-line rounds had", () => {
    expect(stripLane([message], room())).toBe(108);
    expect(stripLane([press, message], room())).toBe(108);
    expect(stripLane([], room())).toBe(0);
  });

  it("grows the lane with the newest message's lines, up to the exchange's most", () => {
    // BAP-76's exchange: 2 lines of words and 4 of reply, 6 lines: 116 px and 10 under it.
    expect(stripLane([message], room({ newest: messageRoundHeight(2, 4) }))).toBe(126);
    expect(stripLane([message], room({ newest: 9999 }))).toBe(188 + 10);
  });

  it("shows a card's newest message whole, in its own height", () => {
    expect(stripLane([message], room({ cardUp: true }))).toBe(54);
    expect(stripLane([message], room({ cardUp: true, newest: messageRoundHeight(2, 4) }))).toBe(
      126,
    );
  });

  it("takes one line each when minimized, with a card up or not", () => {
    const minimized = room({ minimized: true, newest: messageRoundHeight(2, 4) });
    expect(stripLane([message], minimized)).toBe(54);
    expect(stripLane([message], { ...minimized, cardUp: true })).toBe(54);
  });

  it("keeps each row's own room for a card round newest", () => {
    expect(stripLane([message, press], room())).toBe(86);
  });

  it("draws the older round only while the newest leaves it room", () => {
    expect(olderFits(108, 44, messageRoundHeight(1, 1))).toBe(true);
    expect(olderFits(108, 44, messageRoundHeight(1, 2))).toBe(false);
    // A card round's one 22 px row leaves room for 3 lines, not 4.
    expect(olderFits(108, 22, messageRoundHeight(1, 2))).toBe(true);
    expect(olderFits(108, 22, messageRoundHeight(2, 2))).toBe(false);
  });
});
