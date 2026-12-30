import { handedStatus } from "@shared/taskPresentation";
import type { WorkStage } from "@shared/taskStage";
import type { TaskView } from "@shared/tasks";
import type { TaskRecord } from "../storage/taskRecordTypes";

/**
 * Where an open task's own work stands (`TaskView.workStage`), first match.
 * Every fact is typed: a note's words never move a stage. A workflow run the
 * task watches is a check too, and its watch leaves no `ci` event, so the runs
 * it keeps say it (`ownRuns` outlives each watch, `runChecks` was kept before
 * that list). `checkedOnce` is asked last, since it alone reads the timeline.
 */
export function workStageOf(
  record: Pick<TaskRecord, "status" | "shape" | "delivery">,
  row: Pick<TaskView, "status" | "firstmate" | "flags" | "reviewOf" | "waitingCardMerges"> & {
    workPosture?: TaskView["workPosture"];
  },
  checkedOnce: () => boolean,
): WorkStage | undefined {
  if (record.status !== "open" && record.status !== "active") return undefined;
  const answers = record.shape?.deliverable === "answer";
  if (record.status === "open" && handedStatus(row) !== "working")
    return answers ? "plan" : "start";
  const { completionOffers, mergeAuthorization, runWatches, ownRuns, runChecks } =
    record.delivery ?? {};
  if (
    row.reviewOf ||
    row.waitingCardMerges ||
    row.workPosture?.batch ||
    completionOffers?.length ||
    mergeAuthorization
  )
    return "check";
  if (answers) return "plan";
  const ranWorkflow = runWatches?.length || ownRuns?.length || runChecks;
  return row.workPosture?.reason === "checks" || ranWorkflow || checkedOnce() ? "check" : "build";
}
