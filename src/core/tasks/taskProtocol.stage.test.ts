import { taskBoardSchema } from "@shared/tasks";
import type { WorkPosture } from "@shared/workPosture";
import { expect, it } from "vitest";
import { seedDelivery, seedProgressLines } from "../../../tests/helpers/taskDelivery";
import { taskProtocolFixture } from "../../../tests/helpers/taskProtocol";
import { seedTask } from "./seedTask";
import { TIMELINE_CAP } from "./timelineCompaction";

/**
 * INF-1395's approved plan, part stage-marks-app: where a task's own work
 * stands, first match, from the record's typed facts. What the reader adds,
 * the backlog and the closed stages, is taskStage.test.ts's.
 */

const ANSWER = { kind: "research", kind_source: "classifier:test", deliverable: "answer" } as const;
const REVIEW = { kind: "review", kind_source: "host:review", deliverable: "answer" } as const;

const BUILD = { kind: "implement", kind_source: "classifier:test", deliverable: "change" } as const;
const NOTHING_CONTINUES: WorkPosture = { state: "idle", reason: "inactive" };

function board() {
  const postures = new Map<string, WorkPosture>();
  const f = taskProtocolFixture({
    workPosture: (record) => postures.get(record.id) ?? NOTHING_CONTINUES,
  });
  const seed = (id: string, row: Partial<Parameters<typeof seedTask>[1]> = {}) =>
    seedTask(f.tasks, { id, title: `Chart ${id}`, status: "idle", ...row });
  // Parsed as a window or panel receives it, so a field the contract lacks is dropped here too.
  const stage = (id: string) => {
    const row = taskBoardSchema.parse(f.protocol.board()).tasks.find((task) => task.id === id);
    if (!row) throw new Error(`No row ${id}`);
    return row.workStage;
  };
  return { ...f, postures, seed, stage };
}

it("reads unstarted work as a plan or waiting to start, and started work as a plan or a build", () => {
  const { tasks, seed, stage } = board();
  seed("harbour", { status: "queued" });
  seed("tides", { status: "queued", shape: ANSWER });
  seed("pier");
  seed("winds", { shape: ANSWER });
  expect(["harbour", "tides", "pier", "winds"].map(stage)).toEqual([
    "start",
    "plan",
    "build",
    "plan",
  ]);
  tasks.close("pier", { status: "done", reason: "merged", actor: "host" });
  expect(stage("pier")).toBeUndefined();
});

it("stays at check from the first check or review on, through a new version and a folded timeline", () => {
  const { tasks, seed, stage } = board();
  for (const id of ["checked", "reviewed"]) seed(id);
  seedDelivery(tasks, "checked", { ci: "pending" }, { kind: "ci", text: "CI pending" });
  seedDelivery(tasks, "reviewed", {}, { kind: "review", text: "A review began" });
  expect(["checked", "reviewed"].map(stage)).toEqual(["check", "check"]);

  // The next version has no reading of its own yet, and the old reading's line has been folded away.
  seedDelivery(tasks, "checked", { ci: undefined, headSha: "b".repeat(40) });
  seedProgressLines(
    tasks,
    Array.from({ length: TIMELINE_CAP + 5 }, (_, at) => ({
      taskId: "checked",
      // After every other line, so the fold reaches the reading.
      at: Number.MAX_SAFE_INTEGER - TIMELINE_CAP * 2 + at,
      text: `Sounded mark ${at}`,
    })),
  );
  expect(tasks.eventsOfKinds("checked", ["ci"])).toEqual([]);
  expect(stage("checked")).toBe("check");
});

it("stays at check once a workflow it watches has run, whatever its crewmate does next", () => {
  const { tasks, postures, seed, stage } = board();
  const watch = {
    runId: 42,
    attempt: 1,
    name: "Website checks",
    since: 950_000,
    nextAt: 1_120_000,
  };
  for (const id of ["watched", "older"]) seed(id);
  expect(stage("watched")).toBe("build");
  // A watch writes no line of its own, so the runs the record keeps are all that say one ran.
  seedDelivery(tasks, "watched", { runWatches: [watch], ownRuns: [watch.runId] });
  postures.set("watched", { state: "active", reason: "turn" });
  expect(stage("watched")).toBe("check");
  seedDelivery(tasks, "watched", { runWatches: [] });
  expect(stage("watched")).toBe("check");
  // A record from before the kept runs has only its last reading.
  seedDelivery(tasks, "older", {
    runChecks: { runId: 9, name: "linux-checks", state: "passed", at: 5 },
  });
  expect(stage("older")).toBe("check");
});

it("stands at check while its checks or batch run, under review, on a merge card and once offered", () => {
  const { tasks, cards, postures, seed, stage } = board();
  for (const id of ["checks", "batch", "merge", "offered", "built"]) seed(id);
  seed("review", { shape: REVIEW, parentId: "built" });
  postures.set("checks", { state: "active", reason: "checks" });
  // An answer's own batch or offer outranks its being an answer.
  seed("chart", { shape: ANSWER });
  postures.set("chart", { state: "active", reason: "checks", batch: "in-batch" });
  postures.set("batch", { state: "active", reason: "checks", batch: "waiting" });
  cards.push({
    id: "merge-card",
    taskId: "merge",
    author: "crewmate",
    priority: 0,
    title: "Merge the harbour chart",
    meta: "",
    body: "<p>The chart is drawn.</p>",
    actions: [{ id: "merge", label: "Merge", effect: { kind: "merge" } }],
    status: "ready",
    createdAt: 1_000,
  } as never);
  seedDelivery(tasks, "offered", {
    completionOffers: [{ cardId: "offer", actionId: "merge", headSha: "a".repeat(40) } as never],
  });
  for (const id of ["checks", "batch", "chart", "merge", "offered", "review"])
    expect(stage(id), id).toBe("check");
  expect(stage("built")).toBe("build");
});

it("reads work the first mate holds by what it delivers, and waiting to start while other work blocks it", () => {
  const { tasks, seed, stage } = board();
  seed("harbour", { status: "queued", shape: { ...BUILD, doer: "firstmate" } });
  seed("pier", { status: "queued" });
  expect(stage("harbour")).toBe("start");
  expect(tasks.starts.handToFirstmate("harbour", "captain")).toBeTruthy();
  expect(stage("harbour")).toBe("build");
  tasks.graph.link("pier", "harbour", "blocks", "firstmate");
  expect(stage("harbour")).toBe("start");
});
