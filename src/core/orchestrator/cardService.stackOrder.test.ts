import { cardLevel } from "@shared/cardLevel";
import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { seedTask } from "../tasks/seedTask";
import type { TaskService } from "../tasks/taskService";

// The captain's ask (INF-11095): "within each card priority group we order by
// task priority (important first)", and the approved plan's rank sources: a
// reviewer's finding card ranks by its builder, a first mate decision by the
// most urgent task its card named in related, a shared host card by the most
// urgent task it lists, any other card by its own task, and no task or an
// unknown task as normal (P2).

const question = (title: string) => ({
  title,
  body: `<p>${title}</p>`,
  actions: [
    { id: "yes", label: "Yes", default: true },
    { id: "no", label: "No" },
  ],
});
const note = (title: string) => ({ title, body: `<p>${title}</p>`, actions: [] });

/** A task at a priority, 0 urgent to 3 low, as the first mate's update_task sets it. */
function task(tasks: TaskService, id: string, title: string, priority: number): void {
  seedTask(tasks, { id, title, status: "running" });
  tasks.updateFields(id, { priority }, "firstmate");
}

describe("the stack orders each card priority group by task priority", () => {
  let clock = 1_000;
  const now = () => (clock += 1);
  beforeEach(() => {
    clock = 1_000;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const titles = (cards: { snapshot(): Card[] }) => cards.snapshot().map((card) => card.title);

  it("puts an urgent task's card ahead of an older low one in its group, never above a higher group", () => {
    const { tasks, make } = setup(undefined, now);
    task(tasks, "low", "Rename the settings labels", 3);
    task(tasks, "urgent", "Repair the failing release check", 0);
    task(tasks, "asks", "Pick the docs theme", 3);
    const cards = make();
    cards.emitCrewmateCard("low", note("The labels are renamed"), "m");
    cards.emitCrewmateCard("urgent", note("The release check passes"), "m");
    cards.emitCrewmateCard("asks", question("Which docs theme?"), "m");
    cards.closeOut({ kind: "crewmate", taskId: "low" }, "report");
    cards.closeOut({ kind: "crewmate", taskId: "urgent" }, "report");
    cards.closeOut({ kind: "crewmate", taskId: "asks" }, "report");
    expect(titles(cards)).toEqual([
      "Which docs theme?",
      "The release check passes",
      "The labels are renamed",
    ]);
    cards.dispose();
  });

  it("ranks a reviewer's finding card by the builder it asks about", () => {
    const { tasks, make } = setup(undefined, now);
    task(tasks, "other", "Tidy the changelog", 1);
    task(tasks, "builder", "Fix the meter", 0);
    seedTask(tasks, {
      id: "review",
      title: "Review: Fix the meter",
      status: "running",
      parentId: "builder",
      shape: { kind: "review", kind_source: "host:review", basis: "builder" },
    });
    tasks.updateFields("review", { priority: 3 }, "firstmate");
    const cards = make();
    cards.emitCrewmateCard("other", question("Keep the old entries?"), "m");
    cards.emitCrewmateCard("review", { ...question("The meter reads twice"), asking: true }, "m");
    expect(titles(cards)).toEqual(["The meter reads twice", "Keep the old entries?"]);
    cards.dispose();
  });

  it("ranks a first mate decision with no task by the most urgent task it names", () => {
    const { tasks, make } = setup(undefined, now);
    task(tasks, "high", "Plan the payments work", 1);
    task(tasks, "urgent", "Repair the failing release check", 0);
    task(tasks, "low", "Rename the settings labels", 3);
    const cards = make();
    cards.emitCrewmateCard("high", question("Which payment methods?"), "m");
    const naming = cards.addFirstmateCard(question("Hold the release?"));
    const bare = cards.addFirstmateCard(question("Start the new week?"));
    tasks.capture.fileDecision({
      id: "d1",
      title: "Hold the release?",
      cardId: naming,
      related: ["low", "urgent"],
    });
    tasks.capture.fileDecision({ id: "d2", title: "Start the new week?", cardId: bare });
    // The release decision ranks P0 by the most urgent task it names; the one naming
    // no task ranks normal, after the older P1 card.
    expect(titles(cards)).toEqual([
      "Hold the release?",
      "Which payment methods?",
      "Start the new week?",
    ]);
    cards.dispose();
  });

  it("ranks a host card several tasks share by the most urgent task it lists", () => {
    const { tasks, make } = setup(undefined, now);
    task(tasks, "high", "Plan the payments work", 1);
    task(tasks, "urgent", "Repair the failing release check", 0);
    task(tasks, "low", "Rename the settings labels", 3);
    const cards = make();
    const shared = "card-secrets-use-shared";
    tasks.listedTasks.setReader((id) => (id === shared ? ["low", "urgent"] : []));
    const host = (id: string, title: string, taskId?: string) =>
      cards.hostCards.raiseHostCard({
        id,
        title,
        meta: "secrets",
        body: `<p>${title}</p>`,
        actions: [{ id: "deny", label: "Not now", default: true }],
        ...(taskId ? { taskId } : {}),
      });
    host("card-secrets-high", "Give a secret to the payments run?", "high");
    host(shared, "Give secrets to 2 programs?");
    // The shared card is newer, yet ranks P0 by the release task it lists.
    expect(titles(cards)).toEqual([
      "Give secrets to 2 programs?",
      "Give a secret to the payments run?",
    ]);
    cards.dispose();
  });

  it("ranks a card with no task, or a task the record does not know, as a normal task's", () => {
    const { tasks, make } = setup(undefined, now);
    task(tasks, "low", "Rename the settings labels", 3);
    task(tasks, "high", "Plan the payments work", 1);
    const cards = make();
    cards.emitCrewmateCard("low", question("Keep the old labels?"), "m");
    cards.hostCards.raiseHostCard({
      id: "card-host-attention",
      title: "Check the new setting",
      meta: "host",
      body: "<p>Look.</p>",
      actions: [{ id: "ok", label: "OK", variant: "primary", default: true }],
    });
    cards.emitCrewmateCard("high", question("Which payment methods?"), "m");
    const ids = new Map(cards.snapshot().map((card) => [card.title, card]));
    cards.put({ ...(ids.get("Which payment methods?") as Card), id: "card-gone", taskId: "gone" });
    const order = titles(cards);
    // The card about the P1 task is High, so it leads (the captain's alert policy). Among the Normal
    // decisions the app's own question comes first, then the unknown task's card as P2, then P3.
    expect(order).toEqual([
      "Which payment methods?",
      "Check the new setting",
      "Which payment methods?",
      "Keep the old labels?",
    ]);
    expect(cards.snapshot()[2]?.id).toBe("card-gone");
    cards.dispose();
  });

  it("keeps a note put on top and a Not until return first among their kind and level alone", () => {
    const { tasks, make } = setup(undefined, now);
    task(tasks, "low", "Rename the settings labels", 3);
    task(tasks, "urgent", "Repair the failing release check", 0);
    const cards = make();
    const later = cards.emitCrewmateCard("low", question("Keep the old labels?"), "m");
    cards.emitCrewmateCard("urgent", question("Ship the fix today?"), "m");
    cards.putOffs.keep(cards.get(later) as Card, "no", { kind: "word" });
    cards.putOffs.raiseCard(later);
    // The urgent task makes the other question High (the captain's alert policy), so it stays ahead.
    expect(titles(cards)).toEqual(["Ship the fix today?", "Keep the old labels?"]);
    tasks.updateFields("urgent", { priority: 2 }, "firstmate");
    expect(titles(cards)).toEqual(["Keep the old labels?", "Ship the fix today?"]);
    cards.emitCrewmateCard("urgent", note("The fix is ready"), "m");
    cards.closeOut({ kind: "crewmate", taskId: "urgent" }, "report");
    cards.addRecordedFirstmateNote({ title: "Welcome aboard", body: "<p>Hi.</p>" }, () => {}, {
      onTop: true,
    });
    expect(titles(cards)).toEqual([
      "Keep the old labels?",
      "Ship the fix today?",
      "Welcome aboard",
      "The fix is ready",
    ]);
    cards.dispose();
  });

  // The captain's answer: "Sort What's new like any Normal note".
  it("puts the release note behind decisions and behind Urgent and High notes, whether or not a decision waits", () => {
    const { tasks, make } = setup(undefined, now);
    for (const id of ["asks", "urgent", "high", "normal"]) task(tasks, id, `Work on ${id}`, 2);
    const raise = (decision: boolean) => {
      const cards = make();
      const asked = decision && cards.emitCrewmateCard("asks", question("Which theme?"), "m");
      cards.emitCrewmateCard("normal", note("A Normal note"), "m");
      cards.emitCrewmateCard("high", { ...note("A High note"), front: true }, "m");
      cards.emitCrewmateCard("urgent", { ...note("An Urgent note"), high: true }, "m");
      for (const taskId of ["asks", "normal", "high", "urgent"])
        cards.closeOut({ kind: "crewmate", taskId }, "report");
      cards.addRecordedFirstmateNote({ title: "What's new", body: "<p>New.</p>" }, () => {}, {
        onTop: true,
      });
      return { cards, asked };
    };
    const notes = ["An Urgent note", "A High note", "What's new", "A Normal note"];

    const { cards, asked } = raise(true);
    expect(titles(cards)).toEqual(["Which theme?", ...notes]);
    cards.takeDown(asked as string, "answered");
    expect(titles(cards)).toEqual(notes);
    for (const card of cards.snapshot()) cards.takeDown(card.id, "dismissed");
    cards.dispose();

    const quiet = raise(false);
    expect(titles(quiet.cards)).toEqual(notes);
    quiet.cards.dispose();
  });

  // INF-3071: a card its author ends after the captain saw it stays in its place, and it has no buttons by then.
  it("keeps a decision that ended after the captain saw it among the decisions", () => {
    const { tasks, make } = setup(undefined, now);
    task(tasks, "one", "Plan the payments work", 2);
    task(tasks, "two", "Rename the settings labels", 2);
    const cards = make();
    const asked = cards.emitCrewmateCard("one", question("Which payment methods?"), "m");
    cards.emitCrewmateCard("two", { ...note("The labels are renamed"), high: true }, "m");
    cards.closeOut({ kind: "crewmate", taskId: "one" }, "report");
    cards.closeOut({ kind: "crewmate", taskId: "two" }, "report");
    cards.seen(asked, cards.get(asked)?.offerId as string);
    cards.close(asked, { kind: "crewmate", taskId: "one" }, "The bank decided it.");
    expect(cards.ended.stack().map((card) => [card.title, card.actions.length])).toEqual([
      ["Which payment methods?", 0],
      ["The labels are renamed", 0],
    ]);
    cards.dispose();
  });

  // The captain's alert policy and its approved plan: "Urgent and High sort ahead of every Normal card of their
  // kind", and a waiting card takes High from its task's rank, which never notifies.
  it("puts a card marked High ahead of its kind whatever its task ranks, and pushes a level a task's rank changes", () => {
    const { tasks, make, pushes } = setup(undefined, now);
    task(tasks, "low", "Rename the settings labels", 3);
    task(tasks, "normal", "Plan the payments work", 2);
    const cards = make();
    cards.emitCrewmateCard("normal", note("The payments plan is drafted"), "m");
    cards.emitCrewmateCard("low", { ...note("The labels you asked about"), front: true }, "m");
    cards.closeOut({ kind: "crewmate", taskId: "normal" }, "report");
    cards.closeOut({ kind: "crewmate", taskId: "low" }, "report");
    cards.emitCrewmateCard("normal", question("Which payment methods?"), "m");
    vi.runAllTimers();
    const levels = () => pushes.at(-1)?.map((card) => [card.title, cardLevel(card)]);
    expect(levels()).toEqual([
      ["Which payment methods?", "normal"],
      ["The labels you asked about", "high"],
      ["The payments plan is drafted", "normal"],
    ]);
    // The order stays; the card that waits on the person takes its task's new level.
    tasks.updateFields("normal", { priority: 1 }, "firstmate");
    vi.runAllTimers();
    expect(levels()).toEqual([
      ["Which payment methods?", "high"],
      ["The labels you asked about", "high"],
      ["The payments plan is drafted", "normal"],
    ]);
    cards.dispose();
  });

  it("pushes the stack again when a priority change moves its order, and not for a change that leaves it", () => {
    const { tasks, make, pushes } = setup(undefined, now);
    task(tasks, "low", "Rename the settings labels", 3);
    task(tasks, "high", "Plan the payments work", 1);
    const cards = make();
    cards.emitCrewmateCard("low", question("Keep the old labels?"), "m");
    cards.emitCrewmateCard("high", question("Which payment methods?"), "m");
    vi.runAllTimers();
    const pushed = pushes.length;
    expect(pushes.at(-1)?.map((card) => card.title)).toEqual([
      "Which payment methods?",
      "Keep the old labels?",
    ]);

    tasks.updateFields("low", { title: "Rename the settings labels again" }, "firstmate");
    vi.runAllTimers();
    expect(pushes).toHaveLength(pushed);

    tasks.updateFields("low", { priority: 0 }, "firstmate");
    vi.runAllTimers();
    expect(pushes).toHaveLength(pushed + 1);
    expect(pushes.at(-1)?.map((card) => card.title)).toEqual([
      "Keep the old labels?",
      "Which payment methods?",
    ]);
    cards.dispose();
  });
});
