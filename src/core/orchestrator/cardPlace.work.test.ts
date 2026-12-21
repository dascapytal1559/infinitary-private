/**
 * INF-396's card that waits for work, ported onto the card place (the first
 * mate's port instruction): the place a waiting card reads, the two sentences
 * the first mate and the crew read it in, and the rule that such a card still
 * holds its task, which `nextMove.ts` and `reportIntake.ts` read.
 */

import { cardPlaceWords, holdsItsTask, keepsCaptainTurn } from "@shared/cardPlace";
import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { ownPlace } from "./cardPlace";

const key = (taskId: string) => taskId;

function waitingCard(over: number | undefined): Card {
  return {
    id: "card-1",
    title: "Which model?",
    body: "<p>Pick one.</p>",
    awaiting: "work",
    waitsFor: {
      on: [
        { kind: "task", id: "t-12", label: "INF-12" },
        { kind: "card", id: "card-9", label: "the card on INF-14" },
      ],
      since: 1_000,
      message: 3,
      ...(over === undefined ? {} : { over }),
    },
  } as unknown as Card;
}

describe("a card that waits for work, as a place", () => {
  it("reads the labels it waits for, and whether they have ended", () => {
    expect(ownPlace(waitingCard(undefined), {})).toEqual({
      place: "waiting",
      wait: { for: "work", on: ["INF-12", "the card on INF-14"], over: false },
    });
    expect(ownPlace(waitingCard(2_000), {})).toMatchObject({ wait: { over: true } });
  });

  it("says what it waits for while the work is open, and that its buttons still work", () => {
    const place = ownPlace(waitingCard(undefined), {});
    expect(cardPlaceWords(place, key)).toBe(
      "waiting: held off the captain's stack, so they cannot see it, until INF-12, the card on INF-14, which its author's answer to the captain named, ends; its buttons still work",
    );
  });

  it("says the work has ended and the card returns when its author's turn does", () => {
    const place = ownPlace(waitingCard(2_000), {});
    expect(cardPlaceWords(place, key)).toBe(
      "waiting: held off the captain's stack, so they cannot see it, until its author's turn on it ends, since INF-12, the card on INF-14, which it waited for, has ended",
    );
  });

  it("holds its task though the captain has not the turn on it", () => {
    const work = ownPlace(waitingCard(undefined), {});
    const closeOut = {
      place: "waiting",
      wait: { for: "close-out", writer: { kind: "author" } },
    } as const;
    expect(keepsCaptainTurn(work)).toBe(false);
    expect(holdsItsTask(work)).toBe(true);
    expect(holdsItsTask(closeOut)).toBe(false);
    expect(holdsItsTask({ place: "on_stack" })).toBe(true);
    expect(holdsItsTask({ place: "inside", holder: "run", holderPlace: work })).toBe(true);
  });
});
