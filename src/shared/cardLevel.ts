import { appCardLevel } from "./appCards.ts";
import { type Card, isPriorityCard } from "./cards.ts";
import * as m from "./i18n/messages.generated.ts";
import { taskPriorityLevel } from "./taskPriority.ts";

/**
 * How much a card asks of the person, most first (FORK.md, "One level on
 * every card"): a Disaster notifies them with sound, Urgent notifies them
 * silently, High goes ahead of their Normal cards and notifies nobody, Normal
 * waits its turn.
 */
export const CARD_LEVELS = ["disaster", "urgent", "high", "normal"] as const;
export type CardLevel = (typeof CARD_LEVELS)[number];

/**
 * What each level is called on the wire (`Card.level`). Windows and phones from
 * before there were four know "urgent" and "high" as their top two and draw and
 * notify them as such, so those values stay with the top two, and High has one
 * of its own that only a view listing `card-level-front` is sent.
 */
const ON_THE_WIRE = { disaster: "urgent", urgent: "high", high: "front" } as const;
const FROM_THE_WIRE = { urgent: "disaster", high: "urgent", front: "high" } as const;

/** `Card.level` for this level; absent for Normal. */
export function wireCardLevel(level: CardLevel): { level?: NonNullable<Card["level"]> } {
  return level === "normal" ? {} : { level: ON_THE_WIRE[level] };
}

/** How pressing a level is, 0 first, for the stack's order (`compareStack`). */
export function cardLevelRank(level: CardLevel): number {
  return CARD_LEVELS.indexOf(level);
}

/**
 * A card's level, worked out where its task's rank is known: the core, which
 * stamps it on the stage's snapshot (`Card.level`). `taskRank` is the rank of
 * the work the card asks about, 0 urgent to 3 low.
 *
 * Only an author's own mark makes a card a Disaster, and only that or the app's
 * own table makes one Urgent, so a card never notifies for its task's rank
 * alone. Its author's High mark, the table, or a High or Urgent task once the
 * card waits on the person, makes it High. A card that ended waits for nothing.
 */
export function cardLevelOf(
  card: Pick<
    Card,
    "id" | "author" | "actions" | "priorityCard" | "highCard" | "frontCard" | "ended"
  >,
  taskRank: number,
): CardLevel {
  if (card.ended) return "normal";
  if (isPriorityCard(card)) return "disaster";
  if (card.highCard) return "urgent";
  const waits = card.actions.length > 0;
  const row = waits && card.author === "host" ? appCardLevel(card.id) : "normal";
  if (row !== "normal") return row;
  if (card.frontCard) return "high";
  const task = waits ? taskPriorityLevel(taskRank) : "normal";
  return task === "urgent" || task === "high" ? "high" : "normal";
}

/**
 * The level a view reads off a card the core sent. A home without the field
 * still sends the first mate's top mark, so its other cards read Normal.
 */
export function cardLevel(card: Pick<Card, "level" | "priorityCard" | "ended">): CardLevel {
  if (card.level) return FROM_THE_WIRE[card.level];
  return isPriorityCard(card) && !card.ended ? "disaster" : "normal";
}

/** The level's word, the mark's spoken label. */
export function cardLevelWords(level: Exclude<CardLevel, "normal">): string {
  if (level === "disaster") return m.uiCardLevelDisaster();
  return level === "urgent" ? m.uiTaskPriorityUrgent() : m.uiTaskPriorityHigh();
}
