import { type Card, cardLabel, isPriorityCard } from "./cards.ts";

/**
 * The `Card.priority` a card goes up with. A decision sits above every note,
 * and among cards of one kind and level the app's own come first.
 */
export const CARD_PRIORITY = { hostDecision: 40, decision: 30, hostNote: 25, note: 15 } as const;

/**
 * The stack's order, which the core snapshot owns: a Disaster first, then
 * decisions ahead of notes, and among each kind the more pressing level
 * (`cardLevelRank`, 0 first) whoever wrote it. Within one level the higher
 * `Card.priority` leads, so a card put back on top, then the app's own, then
 * the passed-in task rank of the work a card asks about (0 first), then oldest.
 *
 * Infinitary's own welcome and release notes, which go up once on top of the
 * stack (docs/release-notes.md), stand among the decisions while raised.
 */
export function compareStack<
  C extends Pick<Card, "actions" | "appNote" | "priorityCard" | "priority" | "createdAt">,
>(
  a: C,
  b: C,
  rank: (card: C) => number = () => 0,
  levelRank: (card: C) => number = () => 0,
): number {
  const decides = (card: C) =>
    cardLabel(card) === "decision" ||
    (card.appNote === true && card.priority >= CARD_PRIORITY.decision);
  return (
    Number(isPriorityCard(b)) - Number(isPriorityCard(a)) ||
    Number(decides(b)) - Number(decides(a)) ||
    levelRank(a) - levelRank(b) ||
    b.priority - a.priority ||
    rank(a) - rank(b) ||
    a.createdAt - b.createdAt
  );
}
