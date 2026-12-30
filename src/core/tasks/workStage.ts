import { handedStatus } from "@shared/taskPresentation";
import type { WorkStage } from "@shared/taskStage";
import type { TaskView } from "@shared/tasks";
import type { TaskRecord } from "../storage/taskRecordTypes";

/**
 * Where an open task's own work stands (`TaskView.workStage`), first match.
 * Every fact is typed: a note's words never move a stage. `checkedOnce` is
 * asked last, since it alone reads the timeline.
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
  const { completionOffers, mergeAuthorization } = record.delivery ?? {};
  if (
    row.reviewOf ||
    row.waitingCardMerges ||
    row.workPosture?.batch ||
    completionOffers?.length ||
    mergeAuthorization
  )
    return "check";
  if (answers) return "plan";
  return row.workPosture?.reason === "checks" || checkedOnce() ? "check" : "build";
}
