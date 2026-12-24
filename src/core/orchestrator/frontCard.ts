import { type Card, isReadyDecision } from "@shared/cards";

/**
 * Each front card names its task's decision waiting on the captain
 * (FORK.md, "A task's front card"): the first ready decision of the same
 * task in the stage's order, the one its Tasks row reads as waiting
 * (`taskView.ts`, `decisionCards`), so the line and the row agree.
 */
export function withFrontWaiting(cards: readonly Card[]): Card[] {
  return cards.map((card) => {
    if (!card.front || !card.taskId) return card;
    const waiting = cards.find(
      (other) => other.id !== card.id && other.taskId === card.taskId && isReadyDecision(other),
    );
    return waiting
      ? { ...card, front: { waiting: { id: waiting.id, title: waiting.title } } }
      : card;
  });
}
