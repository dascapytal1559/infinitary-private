import { type Card, compareStack, isPriorityCard } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { createEmitCardTool } from "../pi/cardTool";
import { piToolOf } from "../pi/toolSpec";
import { seedTask } from "../tasks/seedTask";

// The captain's ask (the priority-card plan): a first-mate card marked
// `priority` is "always on top", and the host's own raises (Not until, the
// first-launch note) stay below it. Kun's design pass, row 31, as the
// captain chose it: the mark is the card's own yes or no, not a sort number.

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
    expect(cards.get(priority)).toMatchObject({
      priority: 30,
      priorityCard: true,
      holdsPlace: true,
    });
    expect(isPriorityCard(cards.get(priority) as Card)).toBe(true);

    const later = cards.emitCrewmateCard("t1", decision, "m");
    cards.putOffs.keep(cards.get(later) as Card, "left", { kind: "word" });
    cards.putOffs.raiseCard(later);
    expect(cards.get(later)?.priority).toBe(31);
    expect(titles(cards)).toEqual([incident.title, decision.title]);
    const order = cards.snapshot().map((card) => card.id);
    expect(order[0]).toBe(priority);

    cards.addFirstmateCard({ ...incident, id: "incident" });
    expect(cards.get(priority)).toMatchObject({ priority: 30 });
    expect(cards.get(priority)?.priorityCard).toBeUndefined();
    expect(cards.get(priority)?.holdsPlace).toBeUndefined();
  });

  // Kun's row 31: the mark is the card's own, so a Not until return, which
  // gives the card a new number, leaves it marked and first.
  it("keeps its mark through a Not until return, and sent again unchanged after an answer is no change", () => {
    const { tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Build it", status: "idle" });
    const cards = make();
    const later = cards.emitCrewmateCard("t1", decision, "m");
    const priority = cards.addFirstmateCard({ ...incident, id: "incident", priority: true });
    cards.putOffs.keep(cards.get(priority) as Card, "restart", { kind: "word" });
    cards.putOffs.raiseCard(priority);
    expect(cards.get(priority)).toMatchObject({ priority: 31, priorityCard: true });
    expect(titles(cards)).toEqual([incident.title, decision.title]);
    expect(cards.get(later)?.priority).toBe(30);

    const asked = cards.addMessage(priority, "captain", "Is it still down?");
    cards.addMessage(
      priority,
      "firstmate",
      "Yes, still down.",
      undefined,
      undefined,
      undefined,
      false,
      {
        answersMessage: asked.id,
      },
    );
    expect(() =>
      cards.addFirstmateCard({ ...incident, id: "incident", priority: true }),
    ).not.toThrow();
    expect(() => cards.addFirstmateCard({ ...incident, id: "incident" })).toThrow(
      /changes the card again without saying how/,
    );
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

  it("is the first mate's alone: a crewmate's card never takes the mark", () => {
    const { tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Build it", status: "idle" });
    const cards = make();
    const id = cards.emitCrewmateCard("t1", { ...decision, priority: true }, "m");
    expect(cards.get(id)?.priority).toBe(30);
    expect(cards.get(id)?.priorityCard).toBeUndefined();
    expect(cards.get(id)?.holdsPlace).toBeUndefined();
  });

  // The captain's plan for one level on every card: any author may mark a card High.
  it("keeps any author's High mark on the card until a revision leaves it out, and Urgent over both", () => {
    const { tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Build it", status: "idle" });
    const cards = make();
    const note = { title: "The export is ready", body: "<p>It took 4 minutes.</p>", actions: [] };
    const crew = cards.emitCrewmateCard("t1", { ...note, high: true }, "m");
    const own = cards.addFirstmateCard({ ...note, id: "export", high: true });
    const both = cards.addFirstmateCard({ ...incident, id: "both", high: true, priority: true });
    expect(
      [crew, own, both].map((id) => [cards.get(id)?.highCard, cards.get(id)?.priorityCard]),
    ).toEqual([
      [true, undefined],
      [true, undefined],
      [undefined, true],
    ]);
    const levels = () => new Map(cards.snapshot().map((card) => [card.id, card.level]));
    expect([levels().get(own), levels().get(both)]).toEqual(["high", "urgent"]);
    cards.addFirstmateCard({ ...note, id: "export" });
    expect(cards.get(own)?.highCard).toBeUndefined();
    expect(levels().get(own)).toBeUndefined();
  });

  // The same plan, through the tool a crewmate calls and over a restart.
  it("keeps a crewmate's High card through a restart, and drops the mark on its own revision without it", async () => {
    const { tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Build it", status: "idle" });
    let cards = make();
    const tool = piToolOf(
      createEmitCardTool((card) => cards.emitCrewmateCard("t1", card, "m")),
    ) as unknown as { execute(id: string, params: object): Promise<unknown> };
    const note = { id: "export", title: "The export is ready", body: "<p>It took 4 minutes.</p>" };
    await tool.execute("shown", { ...note, high: true });
    cards.closeOut({ kind: "crewmate", taskId: "t1" }, "turn-end");
    const level = () => cards.snapshot().map((card) => [card.title, card.level]);
    expect(level()).toEqual([[note.title, "high"]]);

    cards = make();
    expect(level()).toEqual([[note.title, "high"]]);

    await tool.execute("revised", { ...note, body: "<p>It took 5 minutes.</p>" });
    cards.closeOut({ kind: "crewmate", taskId: "t1" }, "turn-end");
    expect(level()).toEqual([[note.title, undefined]]);
    cards = make();
    expect(level()).toEqual([[note.title, undefined]]);
  });

  it("orders ahead by compareStack alone, so every surface that sorts by it shows it first", () => {
    const first = { priority: 30, priorityCard: true as const, createdAt: 9 };
    const urgent = { priority: 40, createdAt: 1 };
    expect([urgent, first].sort((a, b) => compareStack(a, b))).toEqual([first, urgent]);
  });
});
