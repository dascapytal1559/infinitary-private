import { describe, expect, it } from "vitest";
import { APP_CARD_LEVELS } from "./appCards";
import { CARD_LEVELS, cardLevel, cardLevelOf, wireCardLevel } from "./cardLevel";
import type { Card } from "./cards";

// The captain's alert policy, as the plan they approved for it names four levels: a Disaster only where
// the first mate marked it; Urgent, which notifies, where the author marked it or the app's table says
// work is stopped; High, which does not, where the author marked it, for the app's five permissions, and
// for a card waiting on the person whose task ranks High or Urgent; Normal for the rest.
const ask: Card["actions"] = [{ id: "go", label: "Go ahead" }];
const NORMAL_TASK = 2;
const level = (card: Partial<Card>, taskRank = NORMAL_TASK) =>
  cardLevelOf({ id: "card-harbour-1", author: "crewmate", actions: ask, ...card }, taskRank);

describe("a card's level", () => {
  it("is a Disaster only where the first mate marked it, whatever its task ranks", () => {
    expect(level({ author: "firstmate", priorityCard: true })).toBe("disaster");
    expect(level({ author: "firstmate", priorityCard: true, actions: [] })).toBe("disaster");
    expect(level({ highCard: true }, 0)).toBe("urgent");
  });

  it("is Urgent or High where its author marked it, a note with nothing to choose included", () => {
    for (const actions of [ask, []]) {
      expect(level({ highCard: true, actions }, 3)).toBe("urgent");
      expect(level({ frontCard: true, actions }, 3)).toBe("high");
    }
  });

  it("is High by its task's rank alone while the card waits on the person, never Urgent, and never for a note", () => {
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
    expect(level({ frontCard: true, ended })).toBe("normal");
  });
});

// The plan's table of the app's own cards: Urgent is a lost sign-in, no allowance left, the first mate
// paused or failed, a message that got no answer and a stalled task; High is the five permissions, which
// the policy takes out of what notifies. Every other one is Normal, and none is a Disaster.
const URGENT_APP_CARDS = [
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
];
const PERMISSION_CARDS = [
  "card-secrets-use-t1-0",
  "card-secrets-ask-t1",
  "card-secrets-bring-t1",
  "write-ask-7",
  "integration-ask-7",
];

describe("the app's own card", () => {
  const app = (id: string, more: Partial<Card> = {}, rank = NORMAL_TASK) =>
    level({ id, author: "host", ...more }, rank);

  it("is Urgent where work is stopped until the person acts, High for a permission, and Normal in every other row", () => {
    expect(URGENT_APP_CARDS.filter((id) => app(id) !== "urgent")).toEqual([]);
    expect(PERMISSION_CARDS.filter((id) => app(id) !== "high")).toEqual([]);
    // No task's rank makes a permission notify.
    for (const rank of [0, 1])
      expect(PERMISSION_CARDS.filter((id) => app(id, {}, rank) !== "high")).toEqual([]);
    const others = Object.keys(APP_CARD_LEVELS).filter(
      (start) => ![...URGENT_APP_CARDS, ...PERMISSION_CARDS].some((id) => id.startsWith(start)),
    );
    expect(others).toHaveLength(26);
    expect(others.filter((start) => app(`${start}1`) !== "normal")).toEqual([]);
  });

  it("is High about a High task too, and Normal with nothing to choose", () => {
    expect(app("card-project-change-t1", {}, 1)).toBe("high");
    expect(app("card-stall-t1", {}, 3)).toBe("urgent");
    expect(app("card-stall-t1", { actions: [] })).toBe("normal");
  });

  it("lends its row to no card an agent wrote under the same id", () => {
    expect(level({ id: "card-secrets-use-t1-0" })).toBe("normal");
  });
});

describe("the level a view reads", () => {
  // Older windows and phones know two values, and must go on reading them as the top two.
  it("keeps the two values older views know for the top two levels, and gives High its own", () => {
    expect(CARD_LEVELS.map((each) => wireCardLevel(each).level)).toEqual([
      "urgent",
      "high",
      "front",
      undefined,
    ]);
    expect(CARD_LEVELS.map((each) => cardLevel(wireCardLevel(each)))).toEqual([...CARD_LEVELS]);
  });

  it("is, for an older home's card, the first mate's top mark alone", () => {
    expect(cardLevel({ priorityCard: true })).toBe("disaster");
    expect(cardLevel({})).toBe("normal");
  });
});
