import { type TaskStatusInput, taskStatusLabel, taskStatusOf } from "@shared/taskPresentation";
import type { TaskView } from "@shared/tasks";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RecordPaneChrome } from "../../cards/RecordPaneChrome";
import { CrewSummary } from "../../character/crew/CrewSummary";
import { TaskStatusMark } from "./TaskStatusMark";

const base: TaskStatusInput = {
  status: "open",
  activity: null,
  closedReason: null,
  startPolicy: "on-request",
  flags: { blocked: false, held: false, needsYou: false, ready: true },
  waitingCardId: null,
  children: { total: 0, closed: 0 },
};
/** The rest of a board row, which the summary reads beside its status. */
const view = {
  id: "example",
  key: "DEMO-1",
  title: "Example task",
  kind: "work",
  model: null,
  tier: null,
  delivery: null,
};
const examples: Partial<TaskStatusInput>[] = [
  {},
  { startPolicy: "when-ready" },
  { startPolicy: "when-ready", flags: { ...base.flags, held: true } },
  { children: { total: 2, closed: 0 } },
  { status: "active", activity: "running" },
  { status: "active", activity: "idle", workPosture: { state: "active", reason: "checks" } },
  { status: "active", activity: "idle" },
  { status: "active", activity: "interrupted" },
  { captainWait: true },
  { status: "done" },
  { status: "dropped", closedReason: "failed" },
];

describe("the shared task mark", () => {
  it.each(examples)(
    "carries the same shape and accessible reading through row, summary and record for %j",
    (example) => {
      const reading = taskStatusOf({ ...base, ...example });
      const row = renderToStaticMarkup(<TaskStatusMark reading={reading} />);
      const record = renderToStaticMarkup(
        <RecordPaneChrome
          reading={reading}
          pillTone="neutral"
          taskKey="DEMO-1"
          title="Example task"
        />,
      );
      const summary = renderToStaticMarkup(
        <CrewSummary
          taskId="example"
          facts={{
            task: { ...view, ...base, ...example } as TaskView,
            modelName: (model) => model,
          }}
        />,
      );
      expect(row).toContain(`<title>${taskStatusLabel(reading)}</title>`);
      for (const surface of [record, summary]) {
        expect(surface).toContain(`data-task-mark="${reading.mark}"`);
        expect(surface).toContain(`aria-label="${taskStatusLabel(reading)}"`);
        expect(surface).not.toContain(`<title>${taskStatusLabel(reading)}</title>`);
        expect(surface).toContain(reading.word);
        if (reading.reason) expect(surface).toContain(reading.reason);
      }
    },
  );
  // INF-1395's approved plan: "no dashed wait rings; waits draw grey". The wait keeps its name for a reader and for
  // whatever finds the mark by it, and a turn has none to keep.
  it("draws a background wait as its stage in one plain ring, and names it as a turn has no need to", () => {
    const mark = (reason: "checks" | "job" | "turn", activity: "idle" | "running" = "idle") =>
      renderToStaticMarkup(
        <TaskStatusMark
          reading={taskStatusOf({
            ...base,
            status: "active",
            activity,
            workPosture: { state: "active", reason },
          })}
        />,
      );
    const checks = mark("checks");
    const job = mark("job");
    const turn = mark("turn", "running");
    expect(checks).toContain('data-task-mark="working"');
    expect(checks).toContain('data-task-wait="checks"');
    expect(checks).toContain('aria-label="Working\u2003Waiting for checks"');
    expect(job).toContain('data-task-mark="working"');
    expect(job).toContain('data-task-wait="job"');
    expect(job).toContain('aria-label="Working\u2003Background work continues"');
    expect(turn).toContain('data-task-mark="working"');
    expect(turn).toContain('aria-label="Working"');
    expect(turn).not.toContain("data-task-wait");
    for (const each of [checks, job, turn]) expect(each).not.toContain("stroke-dasharray");
  });
  it("makes closed lifecycle visibly different from the backlog, even without color", () => {
    const backlog = renderToStaticMarkup(<TaskStatusMark reading={taskStatusOf(base)} />);
    const done = renderToStaticMarkup(
      <TaskStatusMark reading={taskStatusOf({ ...base, status: "done" })} />,
    );
    const dropped = renderToStaticMarkup(
      <TaskStatusMark reading={taskStatusOf({ ...base, status: "dropped" })} />,
    );
    expect(backlog).toContain("stroke-dasharray");
    expect(done).toContain('r="7" fill="currentColor"');
    expect(done).not.toContain("<path");
    expect(dropped).toContain('d="M3 3 13 13 M13 3 3 13"');
    expect(dropped).not.toContain("<circle");
  });
});

// Approved batch gate: row, summary and record keep Working and name the batch. INF-1395's approved plan draws it at
// Check, as every other check is, instead of in paired arcs.
it("shows a pending batch at its stage and names it instead of the checks", () => {
  const reading = taskStatusOf({
    ...base,
    status: "active",
    activity: "idle",
    workStage: "check",
    workPosture: { state: "active", reason: "checks", batch: "in-batch" },
  });
  expect(reading).toEqual({
    mark: "working",
    word: "Working",
    reason: "Waiting for the batch check",
    wait: "batch",
    stage: "check",
    who: "rest",
  });
  const rendered = renderToStaticMarkup(<TaskStatusMark reading={reading} />);
  expect(rendered).toContain('data-task-wait="batch"');
  expect(rendered).toContain('aria-label="Working\u2003Waiting for the batch check"');
  expect(rendered).toContain("color:var(--fg-2)");
  expect(rendered).not.toContain("stroke-dasharray");
});

// INF-1395's approved plan, part stage-marks-app: the shape is the task's stage, in a 16-unit box,
// and the color is who it is with. It replaces INF-676's dashed wait rings and INF-9276's batch
// arcs; the accessible name still says which wait it is.
describe("the mark drawn as the task's stage", () => {
  const draw = (row: Partial<TaskStatusInput>, size?: number) => {
    const reading = taskStatusOf({ ...base, status: "active", activity: "idle", ...row });
    return renderToStaticMarkup(<TaskStatusMark reading={reading} {...(size ? { size } : {})} />);
  };
  const RING = 'r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"';
  const DASHED = `${RING} stroke-dasharray="2.6 2.31"`;
  const unstarted = { status: "open", startPolicy: "when-ready" } as const;

  it.each<[string, Partial<TaskStatusInput>, string[]]>([
    ["a dashed ring in the backlog", { status: "open" }, [DASHED]],
    ["a ring for a plan", { workStage: "plan" }, [`${RING}>`]],
    [
      "a quarter while it waits to start",
      { ...unstarted, workStage: "start" },
      [`${RING}>`, 'd="M8 8V1.75A6.25 6.25 0 0 1 14.25 8z" fill="currentColor"'],
    ],
    [
      "a half while it builds",
      { workStage: "build" },
      [`${RING}>`, 'd="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor"'],
    ],
    [
      "three quarters at its checks",
      { workStage: "check" },
      [`${RING}>`, 'd="M8 8V1.75A6.25 6.25 0 1 1 1.75 8z" fill="currentColor"'],
    ],
    ["a full disc once shipped", { status: "done" }, ['r="7" fill="currentColor"']],
    ["a cross once dropped", { status: "dropped" }, ['d="M3 3 13 13 M13 3 3 13" fill="none"']],
  ])("draws %s", (_, row, parts) => {
    const mark = draw(row);
    for (const part of parts) expect(mark).toContain(part);
    expect(mark.match(/<(?:circle|path) /g)).toHaveLength(parts.length);
  });

  it.each<[string, Partial<TaskStatusInput>, string, string]>([
    [
      "a running crewmate in the working color",
      { activity: "running", workPosture: { state: "active", reason: "turn" } },
      "var(--warn)",
      "Working",
    ],
    [
      "a background job in the working color",
      { workPosture: { state: "active", reason: "job" } },
      "var(--warn)",
      "Working\u2003Background work continues",
    ],
    [
      "a wait on checks in grey",
      { workPosture: { state: "active", reason: "checks" } },
      "var(--fg-2)",
      "Working\u2003Waiting for checks",
    ],
    [
      "a wait on a batch in grey",
      { workPosture: { state: "active", reason: "checks", batch: "in-batch" } },
      "var(--fg-2)",
      "Working\u2003Waiting for the batch check",
    ],
    [
      "an interrupted turn in grey",
      { activity: "interrupted" },
      "var(--fg-2)",
      "Interrupted\u2003Work was interrupted",
    ],
    [
      "a card put aside in the accent",
      { waitingCardId: "c", minimizedCardId: "c" },
      "var(--accent)",
      "Waiting on you\u2003A decision card is ready",
    ],
    [
      "the backlog in the quiet grey",
      { status: "open", activity: null },
      "var(--fg-3)",
      "In backlog\u2003Starts when you press Start",
    ],
  ])("draws %s, with no ring outside", (_, row, color, name) => {
    const mark = draw(row);
    expect(mark).toContain(`color:${color}`);
    expect(mark).toContain(`aria-label="${name}"`);
    expect(mark).not.toContain("data-task-ring");
  });

  // 1.25 px wide and 1 px outside the 7-unit shape, at 16 px and at the default 12.
  it.each([
    [16, 8.625, 1.25],
    [12, 9.1667, 1.6667],
  ])("puts a thin accent ring outside what waits on you, at %i px", (size, radius, width) => {
    const mark = draw({ waitingCardId: "c" }, size);
    const ring = /data-task-ring=""[^>]* r="([\d.]+)"[^>]* stroke-width="([\d.]+)"/.exec(mark);
    expect(mark).toContain("color:var(--accent)");
    expect(Number(ring?.[1])).toBeCloseTo(radius, 3);
    expect(Number(ring?.[2])).toBeCloseTo(width, 3);
  });
});
