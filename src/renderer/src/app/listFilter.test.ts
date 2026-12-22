import { type Card, PRIORITY_CARD_BAND } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listLines, shownEntry, stackOf } from "./stack";
import { useShellStore } from "./store";
import { card, DECIDE, resetShell } from "./storeTestKit";

// The captain's ask (INF-556, approved plan part filter-sort): "i can filter
// cards by decision or note or both", and a sort with the orders they picked:
// As now, newest first, oldest first. The filter holds cards back as the
// project focus does, so the list, its folds and the pager agree.

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 22, 2, 0);
const state = () => useShellStore.getState();
const stackIds = () => stackOf(state()).map((entry) => entry.id);

const decision = (id: string, hoursIn: number, overrides: Partial<Card> = {}) =>
  card({
    id,
    status: "ready",
    author: "crewmate",
    meta: "crewmate",
    actions: DECIDE,
    priority: 30,
    createdAt: T0 + hoursIn * HOUR,
    ...overrides,
  });
const note = (id: string, hoursIn: number, overrides: Partial<Card> = {}) =>
  card({
    id,
    status: "ready",
    author: "crewmate",
    meta: "crewmate",
    priority: 15,
    createdAt: T0 + hoursIn * HOUR,
    ...overrides,
  });

// The home's own order: the kind bands, then oldest (`compareStack`).
const shareAccess = decision("share-access", 0);
const moveMail = decision("move-mail", 2);
const signBuild = decision("sign-build", 4);
// The app's own ask: a card with buttons the host wrote.
const reconnect = decision("reconnect", 1, { author: "host", meta: "host", priority: 25 });
const deployGuide = note("deploy-guide", 3);
const loginAlert = note("login-alert", 5);
const home = [shareAccess, moveMail, signBuild, reconnect, deployGuide, loginAlert];

describe("the list's filter", () => {
  beforeEach(resetShell);
  afterEach(resetShell);

  it("shows decisions only, the app's own asks included, and keeps a held view", () => {
    state().applyCards(home);
    state().openRecord("task-1");
    state().setListShow("decisions");
    expect(stackIds()).toEqual([
      "record:task-1",
      "share-access",
      "move-mail",
      "sign-build",
      "reconnect",
    ]);
    expect(state().heldBackCardIds).toEqual(["deploy-guide", "login-alert"]);
    state().setListShow("notes");
    expect(stackIds()).toEqual(["record:task-1", "deploy-guide", "login-alert"]);
    state().setListShow("both");
    expect(stackIds()).toEqual([
      "record:task-1",
      "share-access",
      "move-mail",
      "sign-build",
      "reconnect",
      "deploy-guide",
      "login-alert",
    ]);
  });

  it("brings a note the captain points at forward under Decisions until the filter is chosen again", () => {
    state().applyCards(home);
    state().setListShow("decisions");
    expect(state().focusCard("login-alert")).toBe(true);
    expect(shownEntry(state())?.id).toBe("login-alert");
    // The home's next list keeps it forward; choosing again holds it back.
    state().applyCards(home);
    expect(stackIds()).toContain("login-alert");
    expect(shownEntry(state())?.id).toBe("login-alert");
    state().setListShow("decisions");
    expect(stackIds()).not.toContain("login-alert");
  });

  it("lets go when fewer than two entries would be left, so the list and its menu stay drawn", () => {
    state().applyCards([shareAccess, deployGuide, loginAlert]);
    state().setListShow("decisions");
    expect(state().listShow).toBe("both");
    expect(stackIds()).toEqual(["share-access", "deploy-guide", "login-alert"]);

    state().applyCards([shareAccess, moveMail, deployGuide, loginAlert]);
    state().setListShow("decisions");
    expect(stackIds()).toEqual(["share-access", "move-mail"]);
    // One decision handled: one would be left, so every card shows again.
    state().applyCards([shareAccess, deployGuide, loginAlert]);
    expect(state().listShow).toBe("both");
    expect(stackIds()).toEqual(["share-access", "deploy-guide", "login-alert"]);
  });

  // The approved plan's part show-all: Show all opens the list "with nothing
  // put aside", so the window's filter goes back to Both with it.
  it("goes back to Both when Show every card runs", () => {
    state().applyCards(home);
    state().setListShow("notes");
    expect(stackIds()).toEqual(["deploy-guide", "login-alert"]);
    state().showEveryCard();
    expect(state().listShow).toBe("both");
    expect(state().heldBackCardIds).toEqual([]);
    expect(stackIds()).toEqual([
      "share-access",
      "move-mail",
      "sign-build",
      "reconnect",
      "deploy-guide",
      "login-alert",
    ]);
  });
});

describe("the list's order", () => {
  beforeEach(resetShell);
  afterEach(resetShell);

  it("sorts newest or oldest first after priority cards, keeps the shown card, and goes back to the home's order", () => {
    const urgent = note("urgent", 1, { priority: PRIORITY_CARD_BAND });
    state().applyCards([urgent, ...home]);
    state().nextCard();
    expect(shownEntry(state())?.id).toBe("share-access");

    state().setListOrder("newest");
    expect(stackIds()).toEqual([
      "urgent",
      "login-alert",
      "sign-build",
      "deploy-guide",
      "move-mail",
      "reconnect",
      "share-access",
    ]);
    expect(shownEntry(state())?.id).toBe("share-access");

    state().setListOrder("oldest");
    expect(stackIds()).toEqual([
      "urgent",
      "share-access",
      "reconnect",
      "move-mail",
      "deploy-guide",
      "sign-build",
      "login-alert",
    ]);

    // A new list from the home arrives in that order too.
    const late = decision("late", 6);
    state().applyCards([urgent, ...home, late]);
    expect(stackIds().at(-1)).toBe("late");

    state().setListOrder("now");
    expect(stackIds()).toEqual([
      "urgent",
      "share-access",
      "move-mail",
      "sign-build",
      "reconnect",
      "deploy-guide",
      "login-alert",
      "late",
    ]);
    expect(shownEntry(state())?.id).toBe("share-access");
  });

  it("orders the folds by the chosen order, newest first while it is As now", () => {
    const aside = [deployGuide, loginAlert, shareAccess];
    const fold = (order: "now" | "newest" | "oldest") =>
      listLines({ cards: [], heldBackCardIds: [], records: [] }, aside, [], order).aside.map(
        (entry) => entry.id,
      );
    expect(fold("now")).toEqual(["login-alert", "deploy-guide", "share-access"]);
    expect(fold("newest")).toEqual(["login-alert", "deploy-guide", "share-access"]);
    expect(fold("oldest")).toEqual(["share-access", "deploy-guide", "login-alert"]);
  });
});
