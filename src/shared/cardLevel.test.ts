import { describe, expect, it } from "vitest";
import { APP_CARD_LEVELS } from "./appCards";
import { cardLevel, cardLevelOf } from "./cardLevel";
import type { Card } from "./cards";

// The captain's approved plan for one level on every card: Urgent only where
// the author marked it; High where the author marked it, or the card waits on
// them and its task ranks High or Urgent, or the app's table says so; Normal
// for the rest. Low is no level of a card.
const ask: Card["actions"] = [{ id: "go", label: "Go ahead" }];
const NORMAL_TASK = 2;
const level = (card: Partial<Card>, taskRank = NORMAL_TASK) =>
  cardLevelOf({ id: "card-harbour-1", author: "crewmate", actions: ask, ...card }, taskRank);

describe("a card's level", () => {
  it("is Urgent only where its author marked it, whatever its task ranks", () => {
    expect(level({ author: "firstmate", priorityCard: true })).toBe("urgent");
    expect(level({ author: "firstmate", priorityCard: true, actions: [] })).toBe("urgent");
    expect(level({}, 0)).toBe("high");
  });

  it("is High where its author marked it, a note with nothing to choose included", () => {
    expect(level({ highCard: true })).toBe("high");
    expect(level({ highCard: true, actions: [] })).toBe("high");
    expect(level({ highCard: true }, 3)).toBe("high");
  });

  it("follows the task's rank while the card waits on the person, and never for a note", () => {
    expect([0, 1, 2, 3].map((rank) => level({}, rank))).toEqual([
      "high",
      "high",
      "normal",
      "normal",
    ]);
    expect([0, 1].map((rank) => level({ actions: [] }, rank))).toEqual(["normal", "normal"]);
  });

  it("is Normal once the card ended, however it was marked", () => {
    const ended = { by: "firstmate", at: 1, line: "Fixed without you." } as const;
    expect(level({ author: "firstmate", priorityCard: true, ended }, 0)).toBe("normal");
    expect(level({ highCard: true, ended })).toBe("normal");
  });
});

// The plan's table of the app's own cards: High is a lost sign-in, no
// allowance left, the first mate paused or failed and a message that got no
// answer; and, by the captain's answer "Always High", a secret or integration
// approval and a stalled task. Every other one is Normal, and none is Urgent.
const HIGH_APP_CARDS = [
  "card-fm-flagship-move",
  "card-fm-refused",
  "card-fm-no-headroom",
  "card-fm-turn-failure",
  "card-fm-auth",
  "card-fm-pictures-unread",
  "card-ask-5897",
  "card-auth-account-acct_cl1",
  "card-forge-github.com",
  "card-sign-in-again-mini",
  "card-coming-soon-grok",
  "card-claude-switch-acct_cl1",
  "card-credits-offer-acct_cl1",
  "card-spent-start-acct_cl1",
  "card-cost-acct_cl1",
  "card-crew-refused-acct_cl1",
  "card-stall-t1",
  "card-next-move-t1",
  "card-last-part-t1",
  "card-sandbox-t1",
  "cloud-ask-tides",
  "card-secrets-use-t1-0",
  "card-secrets-ask-t1",
  "card-secrets-bring-t1",
  "write-ask-7",
  "integration-ask-7",
];

describe("the app's own card", () => {
  const app = (id: string, more: Partial<Card> = {}, rank = NORMAL_TASK) =>
    level({ id, author: "host", ...more }, rank);

  it("is High where work is stopped until the person acts, and Normal in every other row", () => {
    expect(HIGH_APP_CARDS.filter((id) => app(id) !== "high")).toEqual([]);
    const others = Object.keys(APP_CARD_LEVELS).filter(
      (start) => !HIGH_APP_CARDS.some((id) => id.startsWith(start)),
    );
    expect(others).toHaveLength(25);
    expect(others.filter((start) => app(`${start}1`) !== "normal")).toEqual([]);
  });

  it("is High about a High task too, and Normal with nothing to choose", () => {
    expect(app("card-project-change-t1", {}, 1)).toBe("high");
    expect(app("card-stall-t1", { actions: [] })).toBe("normal");
  });

  it("lends its row to no card an agent wrote under the same id", () => {
    expect(level({ id: "card-secrets-use-t1-0" })).toBe("normal");
  });
});

describe("the level a view reads", () => {
  it("is the one the core sent, or for an older home's card its urgent mark alone", () => {
    expect(cardLevel({ level: "high" })).toBe("high");
    expect(cardLevel({ priorityCard: true })).toBe("urgent");
    expect(cardLevel({})).toBe("normal");
  });
});
