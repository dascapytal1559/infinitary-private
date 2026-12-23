import { describe, expect, it } from "vitest";
import { heldStep, putOffStep } from "./heldStep";
import { nowGroupOf } from "./nowPanel";
import { recordAttentionOf } from "./recordAttention";
import { taskStatusOf } from "./taskPresentation";
import type { ProjectView, TaskDetail } from "./tasks";
import { presentProjects } from "./taskWaiting";

/** "Update Infinitary in TestFlight", filed after a merge and held by the task that releases the build. */
function step(changes: Partial<TaskDetail> = {}): TaskDetail {
  return {
    id: "3ea9202e",
    key: "INF-141",
    projectId: "infinitary",
    kind: "operation",
    title: "Update Infinitary in TestFlight",
    status: "open",
    activity: null,
    closedReason: null,
    startPolicy: "on-request",
    flags: { blocked: true, held: true, needsYou: false, ready: false },
    blockedBy: ["INF-110"],
    children: { total: 0, closed: 0 },
    waitingCardId: null,
    outcomeSummary: null,
    problem: null,
    requiredAction: { cardId: "card-fm-required-action-3ea9202e", state: "blocked", result: "" },
    ...changes,
  } as TaskDetail;
}

function readings(task: TaskDetail) {
  const projects = [
    {
      id: "infinitary",
      counts: { needsYou: 0, waitingOnYou: 0, open: 1, active: 0, doneRecent: 0 },
    },
  ] as ProjectView[];
  return {
    held: heldStep(task),
    putOff: putOffStep(task),
    panel: nowGroupOf(task),
    page: taskStatusOf(task).mark,
    waitingOnYou: presentProjects(projects, [task])[0]?.counts.waitingOnYou,
    record: recordAttentionOf(task, Date.UTC(2026, 11, 15))?.guidance,
  };
}

// The captain (FORK.md, "Held steps read Queued"): "if it's waiting for another card, can it
// really be said to be waiting on me". The fork audit found each reader testing this for itself,
// and the record promising the step's card while another card of it was already up.
describe("one step reads the same on every screen", () => {
  it("is queued everywhere while only other work can move it", () => {
    expect(readings(step())).toEqual({
      held: true,
      putOff: false,
      panel: "queued",
      page: "queued",
      waitingOnYou: 0,
      record: "Its card comes up for you once that work is done.",
    });
  });

  it.each([
    ["another card of it is up", { waitingCardId: "card-1" }],
    ["a card of it is put aside", { minimizedCardId: "card-1" }],
    ["an answer on it is not marked done", { answerNoteId: "card-1" }],
  ])("waits on the captain everywhere while %s", (_when, changes) => {
    expect(readings(step(changes))).toEqual({
      held: false,
      putOff: false,
      panel: "waiting",
      page: "waiting",
      waitingOnYou: 1,
      record: "This task is blocked by other work.",
    });
  });
});

/** "Share Kat's PC with you and open the setup access": its card put off with Not now, nothing set to bring it back. */
const putOff = (changes: Partial<TaskDetail> = {}) =>
  step({
    title: "Share Kat's PC with you and open the setup access",
    flags: { blocked: false, held: false, needsYou: false, ready: false },
    blockedBy: [],
    requiredAction: {
      cardId: "card-fm-required-action-3ea9202e",
      state: "deferred",
      result: "",
      wayBack: { kind: "none" },
    },
    ...changes,
  });

// The captain, on a step they pressed Not now on: "I consider waiting on me section to be your
// focus and backlog as like you know back of mine".
describe("a step put off with Not now", () => {
  it("lists under Backlog everywhere, outside Waiting on you", () => {
    expect(readings(putOff())).toMatchObject({
      held: false,
      putOff: true,
      panel: "backlog",
      page: "backlog",
      waitingOnYou: 0,
    });
  });

  it.each([
    ["its card is shown again", { waitingCardId: "card-fm-required-action-3ea9202e" }],
    ["its card is put aside", { minimizedCardId: "card-fm-required-action-3ea9202e" }],
  ])("waits on the captain again once %s", (_when, changes) => {
    expect(readings(putOff(changes))).toMatchObject({
      putOff: false,
      panel: "waiting",
      page: "waiting",
      waitingOnYou: 1,
    });
  });
});

// A Run in Terminal or Run with password from the card records the step as deferred until the
// run's result comes back, and it read "Backlog · Put off" while the captain's terminal still held
// it. It waits on the captain's run, so it stays where upstream lists every deferred step.
describe("a step whose run from its card is still out", () => {
  it.each([
    ["in the captain's terminal", {}],
    ["with the captain's password", { password: true as const }],
  ])("waits on the captain everywhere while it runs %s", (_how, opened) => {
    const running = putOff();
    const action = running.requiredAction;
    if (!action) throw new Error("The put-off step has no required action");
    expect(readings({ ...running, requiredAction: { ...action, opened } })).toMatchObject({
      held: false,
      putOff: false,
      panel: "waiting",
      page: "waiting",
      waitingOnYou: 1,
    });
  });
});
