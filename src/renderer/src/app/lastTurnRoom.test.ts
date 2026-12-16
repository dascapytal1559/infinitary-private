import type { StripRound } from "@shared/conversation";
import { describe, expect, it } from "vitest";
import { messageRoundHeight, olderFits, replyLineLimit, stripLane } from "./lastTurnRoom";
import { LAST_TURN_LANE } from "./promptGeometry";

/**
 * Intent: the captain's ask, "Lets update the design to try to show more of
 * the lastest turn from both human and firstmate", as their approved plan
 * set it (docs/composer.md "The last turn", "What shows" and "Room"): the
 * newest message takes their words on up to 2 lines and the reply on the
 * rest of 5, in the room two one-line rounds take, and one line each while a
 * card is up. Heights are lastTurn.css's: a 44 px round, 18 px a line more,
 * 10 px between rounds.
 */

const message: StripRound = { kind: "message", key: "m:1", round: { you: "a", reply: null } };
const press: StripRound = { kind: "choice", key: "c:1", label: "Use bars" };

describe("the strip's lines and room", () => {
  it("leaves the reply 4 lines under one line of words and 3 under two", () => {
    expect([replyLineLimit(1), replyLineLimit(2)]).toEqual([4, 3]);
  });

  it("fits the tallest newest round in the room of two one-line rounds", () => {
    // 2 + 3 lines: 98 px, and 10 px under it.
    expect(messageRoundHeight(2, replyLineLimit(2)) + 10).toBe(LAST_TURN_LANE);
    expect(messageRoundHeight(1, 1)).toBe(44);
  });

  it("keeps that room for a newest message, and each row's own under a card or a card round", () => {
    expect(stripLane([message], false)).toBe(108);
    expect(stripLane([press, message], false)).toBe(108);
    expect(stripLane([message], true)).toBe(54);
    expect(stripLane([message, press], false)).toBe(86);
    expect(stripLane([], false)).toBe(0);
  });

  it("draws the older round only while the newest leaves it room", () => {
    expect(olderFits(108, 44, messageRoundHeight(1, 1))).toBe(true);
    expect(olderFits(108, 44, messageRoundHeight(1, 2))).toBe(false);
    // A card round's one 22 px row leaves room for 3 lines, not 4.
    expect(olderFits(108, 22, messageRoundHeight(1, 2))).toBe(true);
    expect(olderFits(108, 22, messageRoundHeight(2, 2))).toBe(false);
  });
});
