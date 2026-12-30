import { appCardLevel } from "./appCards.ts";
import { type Card, isPriorityCard } from "./cards.ts";
import * as m from "./i18n/messages.generated.ts";
import { taskPriorityLevel } from "./taskPriority.ts";

/**
 * How much a card asks of the person, most first (FORK.md, "One level on
 * every card"): Urgent wakes them, High notifies them and never wakes them,
 * Normal notifies nobody.
 */
export const CARD_LEVELS = ["urgent", "high", "normal"] as const;
export type CardLevel = (typeof CARD_LEVELS)[number];

/**
 * A card's level, worked out where its task's rank is known: the core, which
 * stamps it on the stage's snapshot (`Card.level`). `taskRank` is the rank of
 * the work the card asks about, 0 urgent to 3 low.
 *
 * Only its author's own mark makes a card Urgent. Its author's High mark, or a
 * High or Urgent task or the app's own table once the card waits on the
 * person, makes it High. A card that ended waits for nothing.
 */
export function cardLevelOf(
  card: Pick<Card, "id" | "author" | "actions" | "priorityCard" | "highCard" | "ended">,
  taskRank: number,
): CardLevel {
  if (card.ended) return "normal";
  if (isPriorityCard(card)) return "urgent";
  if (card.highCard) return "high";
  if (card.actions.length === 0) return "normal";
  const task = taskPriorityLevel(taskRank);
  if (task === "urgent" || task === "high") return "high";
  return card.author === "host" ? appCardLevel(card.id) : "normal";
}

/**
 * The level a view reads off a card the core sent. A home without the field
 * still sends the urgent mark, so its other cards read Normal.
 */
export function cardLevel(card: Pick<Card, "level" | "priorityCard" | "ended">): CardLevel {
  if (card.level) return card.level;
  return isPriorityCard(card) && !card.ended ? "urgent" : "normal";
}

/** The level's word, the mark's spoken label. */
export function cardLevelWords(level: Exclude<CardLevel, "normal">): string {
  return level === "urgent" ? m.uiTaskPriorityUrgent() : m.uiTaskPriorityHigh();
}
