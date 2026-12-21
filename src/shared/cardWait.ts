import { formatList } from "./i18n/format.ts";
import * as m from "./i18n/messages.generated.ts";

/** One thing a card waits for, as every view words it: a task by its key, or another card. */
export type CardWaitName = { kind: "task" | "card"; label: string };

/**
 * What a card that waits for work waits for (docs/card-threads.md, "A card
 * that waits for work"): its Tasks row, its thread and the card list's foot
 * all read this, so the three never differ. A wait on another card is the
 * captain's own to end, so it says it waits for their answer there.
 */
export function cardWaitWords(on: readonly CardWaitName[]): string {
  const named = (kind: CardWaitName["kind"]) =>
    formatList(on.filter((entry) => entry.kind === kind).map((entry) => entry.label));
  const tasks = named("task");
  const cards = named("card");
  if (!cards) return m.cardWaitsForWork({ on: tasks });
  return tasks
    ? m.cardWaitsForWorkAndAnswer({ on: tasks, cards })
    : m.cardWaitsForAnswer({ cards });
}
