import { addColumn } from "./addColumn";
import type { AppDatabase } from "./db";

/**
 * The sort number an earlier build of this fork saved a priority card at,
 * kept only to find such cards here: a priority card is now
 * `cards.priority_card` beside its ordinary priority (`Card.priorityCard`).
 */
export const EARLIER_PRIORITY_CARD_NUMBER = 1_000_000;

/**
 * This fork's `cards.priority_card` (FORK.md, "A priority card"), 1 on a card
 * the first mate marked priority and null on every other. It is added outside
 * `MIGRATIONS`, as `computer_readings` is, so upstream's next migration
 * number stays upstream's (docs/upstream-sync.md, "Database migration slot
 * collisions"); an older build of this fork leaves the column unread.
 *
 * In the same transaction that adds the column, a card an earlier build saved
 * at `EARLIER_PRIORITY_CARD_NUMBER` moves to it, at the number `cardPriority`
 * gives a first mate's card (30 with buttons, 15 without). The move walks
 * every card, so it runs that once and never at a later start.
 */
export function addPriorityCardColumn(db: AppDatabase): void {
  db.transaction(() => {
    if (!addColumn(db, "cards", "priority_card", "INTEGER")) return;
    // i18n-exempt: SQL, never shown to a person
    db.prepare(
      `UPDATE cards SET priority_card = 1,
         priority = CASE WHEN json_array_length(actions_json) > 0 THEN 30 ELSE 15 END
       WHERE priority >= ?`,
    ).run(EARLIER_PRIORITY_CARD_NUMBER);
  })();
}
