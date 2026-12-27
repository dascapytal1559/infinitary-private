import { addColumn } from "../addColumn";
import type { AppDatabase } from "../db";
import type { Migration } from "../migration";

/**
 * The newest message of a card's thread the captain has read, on any device
 * (docs/saved-data/card-thread-read.md). A thread saved before it counts as
 * read, so no old message shows as new. `CardThreadStore` is the only writer;
 * no published view reads it. Dropping the column reverses it.
 */
export function addCardThreadRead(db: AppDatabase): void {
  if (!addColumn(db, "cards", "thread_read_through", "INTEGER")) return;
  // i18n-exempt: SQL, never shown
  db.exec(`UPDATE cards SET thread_read_through =
    (SELECT MAX(id) FROM card_messages WHERE card_messages.card_id = cards.id)`);
}

export const migration: Migration = addCardThreadRead;
