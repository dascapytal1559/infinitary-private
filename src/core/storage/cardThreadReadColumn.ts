import { addColumn } from "./addColumn";
import type { AppDatabase } from "./db";

/**
 * This fork's `cards.thread_read_through` (FORK.md, "Chat thread icon on phone
 * cards"): the newest message of the card's thread the captain has read, on any
 * device (docs/saved-data/card-thread-read.md). It is added outside
 * `MIGRATIONS`, as `priority_card` is, so upstream's next migration number
 * stays upstream's; an older build of this fork leaves the column unread.
 *
 * In the same transaction that adds the column, every thread saved before it
 * counts as read, so no old message shows as new. A later start runs neither:
 * it would mark a thread read that the captain has not opened.
 */
export function addCardThreadReadColumn(db: AppDatabase): void {
  db.transaction(() => {
    if (!addColumn(db, "cards", "thread_read_through", "INTEGER")) return;
    // i18n-exempt: SQL, never shown to a person
    db.exec(`UPDATE cards SET thread_read_through =
      (SELECT MAX(id) FROM card_messages WHERE card_messages.card_id = cards.id)`);
  })();
}
