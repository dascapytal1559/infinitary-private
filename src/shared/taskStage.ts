import { FACT_GAP } from "./factGap";
import * as m from "./i18n/messages.generated.ts";
import type { TaskView } from "./tasks";

/**
 * How far a task has come, drawn as the shape of its mark (docs/task-board.md,
 * "A task's stage"). A pie that fills: a dashed ring in the backlog, then a
 * quarter, a half and three quarters, and a full disc once shipped; a plan is
 * the open ring, since an answer ships no change.
 */
export type TaskStage = "backlog" | WorkStage | "shipped" | "dropped";

/** Where the task's own work stands while it is open, which the home reads from the record. */
export type WorkStage = NonNullable<TaskView["workStage"]>;

/**
 * Who a task is with, drawn as its mark's color: `you` and `aside` (a card of
 * it put aside) the accent, `crew` the working color, `rest` grey.
 */
export type TaskWho = "you" | "aside" | "crew" | "rest";

type StageInput = Pick<TaskView, "status"> & Partial<Pick<TaskView, "workStage">>;

/**
 * The stage of a task whose own status reads `own`: its own even where a
 * parent's word is its parts'. A task in the backlog whose card asks the
 * captain reads Waiting on you, so it stands at the stage its work reached.
 */
export function taskStageOf(task: StageInput, own: string): TaskStage {
  if (own === "done") return "shipped";
  if (own === "dropped") return "dropped";
  if (own === "backlog") return "backlog";
  // A home before this field sends no stage: only whether the work began is known.
  return task.workStage ?? (task.status === "open" ? "start" : "build");
}

/**
 * Whether a crewmate is running this moment: a turn, or a job of its own. A
 * wait on checks, a batch, a timer, guidance or a settlement is not one, so
 * it draws grey and its words say what it waits for.
 */
export function crewRunning(
  task: Pick<TaskView, "status" | "activity"> & Partial<Pick<TaskView, "workPosture">>,
): boolean {
  if (task.status !== "active") return false;
  const posture = task.workPosture;
  if (!posture) return task.activity === "running";
  return posture.state === "active" && (posture.reason === "turn" || posture.reason === "job");
}

const stageWords: Record<TaskStage, () => string> = {
  backlog: m.taskStatusWordBacklog,
  plan: m.taskStagePlan,
  start: m.taskStatusWordQueued,
  build: m.taskStageBuild,
  check: m.taskStageCheck,
  shipped: m.taskStageShipped,
  dropped: m.taskStatusWordDropped,
};

/** A record pill's words: the stage, then the status, said once where both are one word. */
export function taskPillWords({ stage, word }: { stage: TaskStage; word: string }): string {
  const named = stageWords[stage]();
  return named === word ? word : `${named}${FACT_GAP}${word}`;
}
