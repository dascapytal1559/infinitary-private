import type { Card } from "@shared/cards";
import { endedLineOf } from "@shared/endedCard";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { takeCharacterNotice } from "../character/emoteSignal";
import { reconcileStack, shownEntry, stackOf } from "./stack";
import { useShellStore } from "./store";
import { card, DECIDE, resetShell } from "./storeTestKit";

// The ask: "if you get a new card it won't show unless it's urgent. Like
// there's no indicator that new cards have come up". What a journey can see
// is in tests/e2e/do-not-disturb.spec.ts; these are the rest of the hold.
describe("do not disturb", () => {
  const ready = (id: string, title: string, overrides: Partial<Card> = {}) =>
    card({
      id,
      status: "ready",
      title,
      body: `<p>${title}</p>`,
      actions: DECIDE,
      seen: true,
      createdAt: 1_798_000_000_000,
      ...overrides,
    });
  const photos = ready("photos", "Choose how the travel page shows its photos");
  const recipes = ready("recipes", "The recipe search finds ingredients");
  const backup = { title: "The nightly backup finished", seen: false } as const;
  const shop = ready("shop", "The shop is not taking payments", {
    priorityCard: true,
    level: "urgent",
    seen: false,
  });
  const state = () => useShellStore.getState();
  const shownId = () => shownEntry(state())?.id;
  const stackIds = () => stackOf(state()).map((entry) => entry.id);
  const reset = () => {
    takeCharacterNotice();
    resetShell();
  };
  beforeEach(reset);
  afterEach(reset);
  const read = () => {
    state().applyCards([photos, recipes]);
    state().focusCard("photos");
    state().beginDoNotDisturb();
  };

  it("holds back a card that would take the stage by itself, and draws no notice of it", () => {
    read();
    takeCharacterNotice();
    state().applyCards([
      ready("backup", backup.title, { ...backup, holdsPlace: true }),
      photos,
      recipes,
    ]);
    expect(shownId()).toBe("photos");
    expect(stackIds()).toEqual(["photos", "recipes"]);
    expect(takeCharacterNotice()).toBe(false);
  });

  it("holds back a High card, and lets an Urgent one through", () => {
    read();
    const contract = ready("contract", "Sign the venue contract", {
      highCard: true,
      level: "high",
      seen: false,
    });
    state().applyCards([contract, photos, recipes]);
    expect(shownId()).toBe("photos");
    expect(stackIds()).toEqual(["photos", "recipes"]);
    state().applyCards([shop, contract, photos, recipes]);
    expect(shownId()).toBe("shop");
    expect(stackIds()).toEqual(["shop", "photos", "recipes"]);
  });

  it("holds back an Urgent card that ended while the read card was typed in", () => {
    read();
    const cards = [shop, photos, recipes];
    const none = () => false;
    const typed = reconcileStack(state(), cards, none, true).state;
    const { level: _level, ...rest } = shop;
    const ended: Card[] = [
      {
        ...rest,
        actions: [],
        ended: { by: "firstmate", at: 1_798_000_060_000, ...endedLineOf("firstmate") },
      },
      photos,
      recipes,
    ];
    const after = reconcileStack({ ...state(), ...typed, cards }, ended, none, false).state;
    expect(shownEntry({ ...state(), ...typed, ...after, cards: ended })?.id).toBe("photos");
  });

  it("shows a revision of the card being read", () => {
    read();
    const revised = { ...photos, body: "<p>Grouped by trip opens in 1.4 s</p>" };
    state().applyCards([revised, recipes]);
    expect(shownEntry(state())).toMatchObject({ id: "photos", body: revised.body });
    expect(state().doNotDisturb).not.toBeNull();
  });

  it("ends as the read card leaves, and every held card joins as new in that step", () => {
    read();
    const held = ready("backup", backup.title, backup);
    state().applyCards([held, photos, recipes]);
    state().applyCards([held, recipes]);
    expect(state().doNotDisturb).toBeNull();
    expect(stackIds()).toEqual(["backup", "recipes"]);
    expect(shownId()).toBe("backup");
  });

  it("keeps an Urgent card waiting while the read card is typed in, then brings it to the front", () => {
    read();
    const cards = [shop, photos, recipes];
    const none = () => false;
    const typed = reconcileStack(state(), cards, none, true).state;
    expect(shownEntry({ ...state(), ...typed, cards })?.id).toBe("photos");
    const done = reconcileStack({ ...state(), ...typed, cards }, cards, none, false).state;
    expect(shownEntry({ ...state(), ...typed, ...done, cards })?.id).toBe("shop");
  });
});
