import { EARLIER_PRIORITY_CARD_NUMBER } from "@shared/cards";
import { addColumn } from "./addColumn";
import type { AppDatabase } from "./db";

/**
 * This fork's `cards.priority_card` (FORK.md, "An urgent card" and "One level
 * on every card"): 1 on a card the first mate marked a Disaster, 2 on one its
 * author marked Urgent, 3 on one its author marked High and null on every
 * other. A build before 2 or 3 reads it as no mark. It is added outside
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
