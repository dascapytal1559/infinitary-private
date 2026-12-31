import { describe, expect, it } from "vitest";
import type { Card } from "./cards";
import { type TaskStatusInput, taskStatusOf } from "./taskPresentation";
import { taskPillWords } from "./taskStage";
import type { TaskView } from "./tasks";
import { presentTask } from "./taskWaiting";

/**
 * INF-1395's approved plan, part stage-marks-app: a task's mark is its stage
 * as a shape and who it is with as a color, first match in each. Where a
 * task's own work stands (`workStage`) is the home's to say, and
 * taskProtocol.stage.test.ts owns it.
 */
const base: TaskStatusInput = {
  status: "active",
  activity: "idle",
  closedReason: null,
  startPolicy: "when-ready",
  flags: { blocked: false, held: false, needsYou: false, ready: false },
  waitingCardId: null,
  children: { total: 0, closed: 0 },
  workPosture: { state: "idle", reason: "inactive" },
  workStage: "build",
};
const unstarted = { status: "open", activity: null, workPosture: undefined } as const;
const backlog = { ...unstarted, startPolicy: "on-request" } as const;
const running = {
  activity: "running",
  workPosture: { state: "active", reason: "turn" },
} as const;

const read = (row: Partial<TaskStatusInput>) => taskStatusOf({ ...base, ...row });

describe("the stage a task's mark is shaped as", () => {
  it.each<[string, Partial<TaskStatusInput>, string]>([
    ["in the backlog", { ...backlog, workStage: "start" }, "backlog"],
    ["started, then sent back to the backlog", { backlogSince: 1, workStage: "check" }, "backlog"],
    ["a plan in the backlog", { ...backlog, workStage: "plan" }, "backlog"],
    // The first mate's ruling on the approved plan: a card in the backlog asks at the stage its work reached.
    [
      "a backlog task whose card asks",
      { ...backlog, workStage: "plan", waitingCardId: "c" },
      "plan",
    ],
    [
      "a backlog task whose card was put aside",
      { ...backlog, workStage: "start", waitingCardId: "c", minimizedCardId: "c" },
      "start",
    ],
    ["waiting to start", { ...unstarted, workStage: "start" }, "start"],
    ["working on an answer", { ...running, workStage: "plan" }, "plan"],
    ["building", { ...running, workStage: "build" }, "build"],
    ["checked", { ...running, workStage: "check" }, "check"],
    ["finished", { status: "done", workStage: undefined }, "shipped"],
    ["dropped", { status: "dropped", workStage: undefined }, "dropped"],
    // The first mate's ruling: a parent keeps its own stage under its parts' word.
    ["a backlog parent whose part works", { ...backlog, partsStatus: "working" }, "backlog"],
    ["an answered plan with parts open", { status: "done", partsStatus: "working" }, "shipped"],
    ["unstarted, from an older home", { ...unstarted, workStage: undefined }, "start"],
    ["started, from an older home", { workStage: undefined }, "build"],
  ])("%s", (_, row, stage) => {
    expect(read(row).stage).toBe(stage);
  });
});

describe("who a task is with, which colors its mark", () => {
  it.each<[string, Partial<TaskStatusInput>, string]>([
    ["its card asks while its crewmate runs", { ...running, waitingCardId: "c" }, "you"],
    ["its answer is ready", { answerNoteId: "n" }, "you"],
    ["a turn runs", running, "crew"],
    ["a job of its own runs", { workPosture: { state: "active", reason: "job" } }, "crew"],
    ["running before its posture is read", { activity: "running", workPosture: undefined }, "crew"],
    ["handed to the first mate", { ...backlog, firstmate: "handed" }, "crew"],
    ["its card is put aside while it runs", { ...running, minimizedCardId: "c" }, "crew"],
    // The captain's answer on the approved plan: a put-aside card stays blue without the ring.
    ["the card it asks with is put aside", { waitingCardId: "c", minimizedCardId: "c" }, "aside"],
    ["its answer is put aside", { answerNoteId: "c", minimizedCardId: "c" }, "aside"],
    ["a card that asks nothing is put aside", { minimizedCardId: "c" }, "aside"],
    ["one card is put aside and another asks", { waitingCardId: "d", minimizedCardId: "c" }, "you"],
    ["waiting for its checks", { workPosture: { state: "active", reason: "checks" } }, "rest"],
    [
      "waiting in a batch",
      { workPosture: { state: "active", reason: "checks", batch: "in-batch" } },
      "rest",
    ],
    ["waiting for a time", { workPosture: { state: "active", reason: "timed-wait" } }, "rest"],
    ["interrupted", { activity: "interrupted" }, "rest"],
    ["doing nothing", {}, "rest"],
    ["a parent whose part works", { ...backlog, partsStatus: "working" }, "crew"],
    ["a parent whose part waits on the captain", { ...backlog, partsStatus: "waiting" }, "you"],
    ["a parent whose part is idle", { ...backlog, partsStatus: "idle" }, "rest"],
  ])("%s", (_, row, who) => {
    expect(read(row).who).toBe(who);
  });
});

// The captain's answer on the approved plan, "Blue without the ring: still yours", for a task
// with more than one card: the ring is the asking card's own, in whichever order they stand and
// whatever else goes on. A name with "-" is put aside, one with "?" waits for its author's reply.
const checks = { workPosture: { state: "active", reason: "checks" } } as const;
const step = (state: "ready" | "blocked"): Partial<TaskView> => ({
  ...checks,
  waitingCardId: null,
  blockedBy: [],
  requiredAction: { cardId: "decision", state, result: "" },
});
it.each<[string, string[], string, Partial<TaskView>?, string?]>([
  ["its note, then its decision, both put aside", ["-note", "-decision"], "aside"],
  ["its decision, then its note, both put aside", ["-decision", "-note"], "aside"],
  ["its note put aside before a decision still up", ["-note", "decision"], "you"],
  ["its note put aside after a decision still up", ["decision", "-note"], "you"],
  ["its note up and its decision put aside", ["note", "-decision"], "aside"],
  ["another decision than the one the board named put aside", ["-note", "-sibling"], "aside"],
  ["its decision put aside while checks run", ["-note", "-decision"], "aside", checks],
  ["its decision up while checks run", ["-note", "decision"], "you", checks],
  [
    "its decision put aside while guidance waits",
    ["-decision"],
    "aside",
    { workPosture: { state: "active", reason: "guidance" } },
  ],
  ["its decision put aside while a note is owed a reply", ["note?", "-decision"], "aside"],
  ["its step's card put aside while checks run", ["-decision"], "aside", step("ready")],
  [
    "its held step's card put aside while checks run",
    ["-decision"],
    "rest",
    step("blocked"),
    "Waiting to start",
  ],
])(
  "rings a task by the card it asks with: %s",
  (_, stack, who, row = {}, word = "Waiting on you") => {
    const cards = stack.map((name) => {
      const id = name.replace(/[-?]/g, "");
      return {
        id,
        taskId: "t",
        status: "ready",
        body: "<p>Two would do.</p>",
        actions: id === "note" ? [] : [{ id: "first", label: "The first" }],
        ...(name.startsWith("-") ? { minimized: true } : {}),
        ...(name.endsWith("?") ? { awaiting: "answer" } : {}),
      } as unknown as Card;
    });
    const task = { ...base, id: "t", waitingCardId: "decision", ...row } as unknown as TaskView;
    const shown = taskStatusOf(presentTask(task, cards));
    expect([shown.word, shown.who]).toEqual([word, who]);
  },
);

it("a record's pill names the stage before the status, and one word once", () => {
  const words = (row: Partial<TaskStatusInput>) => taskPillWords(read(row));
  expect(words(running)).toBe("Build\u2003Working");
  expect(words({ workStage: "plan", waitingCardId: "c" })).toBe("Plan\u2003Waiting on you");
  expect(words({ workStage: "check" })).toBe("Check\u2003Idle");
  expect(words({ status: "done" })).toBe("Shipped\u2003Done");
  expect(words(backlog)).toBe("In backlog");
  expect(words({ ...unstarted, workStage: "start" })).toBe("Waiting to start");
  expect(words({ status: "dropped" })).toBe("Dropped");
});
