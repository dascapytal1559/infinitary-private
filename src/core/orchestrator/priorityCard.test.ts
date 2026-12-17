import { type Card, compareStack, isPriorityCard, PRIORITY_CARD_BAND } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { seedTask } from "../tasks/seedTask";

// The captain's ask (the priority-card plan): a first-mate card marked
// `priority` is "always on top", in a band above every other, and the
// host's own raises (Not until, the first-launch note) stay below it.

const decision = {
  title: "Which way?",
  body: "<p>Two ways to go.</p>",
  actions: [
    { id: "left", label: "Left" },
    { id: "right", label: "Right", default: true },
  ],
};
const incident = {
  title: "The trading engine stopped",
  body: "<p>Restart it within the minute.</p>",
  actions: [{ id: "restart", label: "Restart", default: true }],
};
const titles = (cards: { snapshot: () => Card[] }) => cards.snapshot().map((card) => card.title);

describe("a priority card", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sorts above a later decision and a Not until return, and a revision without the flag unpins it", () => {
    const { tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Build it", status: "idle" });
    const cards = make();
    const priority = cards.addFirstmateCard({ ...incident, id: "incident", priority: true });
    expect(cards.get(priority)).toMatchObject({ priority: PRIORITY_CARD_BAND, holdsPlace: true });
    expect(isPriorityCard(cards.get(priority) as Card)).toBe(true);

    const later = cards.emitCrewmateCard("t1", decision, "m");
    cards.putOffs.keep(cards.get(later) as Card, "left", { kind: "word" });
    cards.putOffs.raiseCard(later);
    // The raise lands one above the highest card below the band, never in it.
    expect(cards.get(later)?.priority).toBeLessThan(PRIORITY_CARD_BAND);
    expect(titles(cards)).toEqual([incident.title, decision.title]);
    const order = cards.snapshot().map((card) => card.id);
    expect(order[0]).toBe(priority);

    cards.addFirstmateCard({ ...incident, id: "incident" });
    expect(cards.get(priority)).toMatchObject({ priority: 30 });
    expect(cards.get(priority)?.holdsPlace).toBeUndefined();
  });

  // A Not until return lifts the card above its base 30, which a revision
  // rebuilds; the same card sent again after answering the captain is not a
  // change, so it needs no reply saying what changed.
  it("reads a raised card sent again unchanged after an answer as no change", () => {
    const { tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Build it", status: "idle" });
    const cards = make();
    const id = cards.emitCrewmateCard("t1", decision, "m");
    cards.putOffs.keep(cards.get(id) as Card, "left", { kind: "word" });
    cards.putOffs.raiseCard(id);
    expect(cards.get(id)?.priority).toBeGreaterThan(30);

    const asked = cards.addMessage(id, "captain", "Why left?");
    cards.addMessage(id, "crewmate", "Left is shorter.", undefined, undefined, undefined, false, {
      answersMessage: asked.id,
    });
    expect(() => cards.emitCrewmateCard("t1", { ...decision, id }, "m")).not.toThrow();
    expect(() =>
      cards.emitCrewmateCard("t1", { ...decision, id, title: "Which way now?" }, "m"),
    ).toThrow(/changes the card again without saying how/);
  });

  it("is the first mate's alone: a crewmate's card never takes the band", () => {
    const { tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Build it", status: "idle" });
    const cards = make();
    const id = cards.emitCrewmateCard("t1", { ...decision, priority: true }, "m");
    expect(cards.get(id)?.priority).toBe(30);
    expect(cards.get(id)?.holdsPlace).toBeUndefined();
  });

  it("orders ahead by compareStack alone, so every surface that sorts by it shows it first", () => {
    const first = { priority: PRIORITY_CARD_BAND, createdAt: 9 };
    const urgent = { priority: 40, createdAt: 1 };
    expect([urgent, first].sort((a, b) => compareStack(a, b))).toEqual([first, urgent]);
  });
});
