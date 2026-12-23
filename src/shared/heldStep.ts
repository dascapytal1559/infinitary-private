import type { TaskView } from "./tasks";

/** What the rule reads: a board row, or a record with the cards up on it (`heldRecord`, src/core/tasks/heldRecord.ts). */
export type HeldStepInput = Pick<TaskView, "status"> & {
  requiredAction?: Pick<NonNullable<TaskView["requiredAction"]>, "state" | "opened">;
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
  return stepIn(task, "blocked");
}

/**
 * A step the captain put off with Not now while no card or answer of it is
 * theirs to act on (docs/required-actions.md, "A step's way back"): it lists
 * under Backlog, waiting on their word as any backlog work does, and leaves
 * Waiting on you until its card is shown again (the captain's ruling: "I
 * consider waiting on me section to be your focus and backlog as like you
 * know back of mine"). The same readers ask it as ask `heldStep`, through
 * `stepOffYou` where only whether the captain is waited on matters.
 *
 * A Run in Terminal or Run with password from the card also records the step
 * as deferred, with its run `opened`, until the run's result comes back: that
 * step waits on the captain's own terminal or password run, not on their word,
 * so it stays under Waiting on you, where upstream lists every deferred step.
 */
export function putOffStep(task: HeldStepInput): boolean {
  return stepIn(task, "deferred") && !task.requiredAction?.opened;
}

/** A step held by other work or put off: counted in no Waiting on you number. */
export function stepOffYou(task: HeldStepInput): boolean {
  return heldStep(task) || putOffStep(task);
}

function stepIn(task: HeldStepInput, state: "blocked" | "deferred"): boolean {
  return (
    (task.status === "open" || task.status === "active") &&
    task.requiredAction?.state === state &&
    !task.waitingCardId &&
    !task.minimizedCardId &&
    !task.answerNoteId
  );
}
