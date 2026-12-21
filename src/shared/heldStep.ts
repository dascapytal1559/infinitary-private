import type { TaskView } from "./tasks";

/** What the rule reads: a board row, or a record with the cards up on it (`heldRecord`, src/core/tasks/heldRecord.ts). */
export type HeldStepInput = Pick<TaskView, "status"> & {
  requiredAction?: Pick<NonNullable<TaskView["requiredAction"]>, "state">;
} & Partial<Pick<TaskView, "waitingCardId" | "minimizedCardId" | "answerNoteId">>;

/**
 * A step only the captain can do whose card waits for the work it needs
 * (docs/required-actions.md, "A step's waits"): it waits on that work, not
 * on them. With another card of it up or put aside, or an answer on it not
 * yet marked done, they can act, so it is theirs again. The Tasks panel, the
 * task page, the counts and the first mate's backlog all ask this, so one
 * step never reads two ways; `PhoneTask.heldStep` is each phone kit's copy.
 */
export function heldStep(task: HeldStepInput): boolean {
  return (
    (task.status === "open" || task.status === "active") &&
    task.requiredAction?.state === "blocked" &&
    !task.waitingCardId &&
    !task.minimizedCardId &&
    !task.answerNoteId
  );
}
