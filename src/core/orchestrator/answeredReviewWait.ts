import type { TaskService } from "../tasks/taskService";
import type { IdleLadder } from "./idleLadder";

/**
 * End the wait a reviewer declared once the card it named is gone and no
 * question of its review is open. The captain's choice there goes to the
 * builder, so no turn of the reviewer's starts to end it
 * (`TaskTurns.clearDeclaration`).
 */
export function endAnsweredReviewWait(
  core: {
    options: { tasks: TaskService };
    ladder: Pick<IdleLadder, "cardOpen" | "openQuestions" | "syncCaptainGate">;
  },
  reviewId: string,
  now: number,
): void {
  const { tasks } = core.options;
  const wait = tasks.get(reviewId)?.delivery?.captainWait;
  if (!wait || (wait.cardId && core.ladder.cardOpen(wait.cardId))) return;
  if (core.ladder.openQuestions().has(reviewId)) return;
  tasks.delivery.clearCaptainWait(reviewId);
  core.ladder.syncCaptainGate(reviewId, now);
}
