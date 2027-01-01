import { type Card, isPriorityCard } from "./cards.ts";

/**
 * The `Card.priority` a card goes up with. A decision sits above every note,
 * and among cards of one kind and level the app's own come first.
 */
export const CARD_PRIORITY = { hostDecision: 40, decision: 30, hostNote: 25, note: 15 } as const;

const PLACES: readonly number[] = Object.values(CARD_PRIORITY);

/** The number that puts a card on top of ones up to `top`, never one a card goes up with. */
export function raisedPriority(top: number): number {
  return PLACES.includes(top + 1) ? top + 2 : top + 1;
}

/** A card put back on top, by a "Not until" or its return, has a number of its own above the rest (`CardService.topPriority`). */
function raisedTo(card: Pick<Card, "priority">): number {
  return PLACES.includes(card.priority) ? 0 : card.priority;
}

/**
 * The stack's order, which the core snapshot owns: a Disaster first, then
 * decisions ahead of notes, and among each kind a card put back on top, then the
 * more pressing level (`cardLevelRank`, 0 first) whoever wrote it, then the
 * app's own, then the passed-in task rank of the work a card asks about (0
 * first), then oldest.
 */
export function compareStack<C extends Pick<Card, "priorityCard" | "priority" | "createdAt">>(
  a: C,
  b: C,
  rank: (card: C) => number = () => 0,
  levelRank: (card: C) => number = () => 0,
): number {
  const decides = (card: C) => card.priority >= CARD_PRIORITY.decision;
  return (
    Number(isPriorityCard(b)) - Number(isPriorityCard(a)) ||
    Number(decides(b)) - Number(decides(a)) ||
    raisedTo(b) - raisedTo(a) ||
    levelRank(a) - levelRank(b) ||
    b.priority - a.priority ||
    rank(a) - rank(b) ||
    a.createdAt - b.createdAt
  );
}
