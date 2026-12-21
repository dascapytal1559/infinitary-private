import { type Card, isReadyDecision, onStage } from "@shared/cards";
import { heldStep } from "@shared/heldStep";
import type { TaskRecord } from "../storage/taskRecords";

/** The card stack, as far as a held step reads it. */
export type StepCards = { snapshot(): readonly Card[] };

/**
 * `heldStep` for a saved record, whose cards the stack holds. It passes no
 * answer note: only started work has one (`CardService.answerNoteForTask`).
 */
export function heldRecord(
  record: Pick<TaskRecord, "id" | "status" | "delivery">,
  stack: StepCards | undefined,
): boolean {
  const requiredAction = record.delivery?.captainAction;
  // Most records are no step, and the stack is read only for one.
  if (!requiredAction) return false;
  const cards = stack?.snapshot().filter((card) => card.taskId === record.id) ?? [];
  return heldStep({
    status: record.status,
    requiredAction,
    waitingCardId: cards.find(isReadyDecision)?.id ?? null,
    minimizedCardId: cards.find((card) => card.minimized && onStage(card))?.id,
  });
}
