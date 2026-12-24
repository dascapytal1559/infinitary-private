import type { AppDatabase } from "./db";

/**
 * This fork's own table (FORK.md, "A task's front card"): the one card a
 * task's crewmate marked as its front card, one row per task. It is made
 * outside `MIGRATIONS`, as `computer_readings` is, so upstream's next
 * migration number stays upstream's (docs/upstream-sync.md, "Database
 * migration slot collisions"); an older build leaves it unread. `CardStore`
 * is its one writer, and a row whose card has closed marks nothing.
 */
// i18n-exempt: SQL, never shown to a person
export const TASK_FRONT_CARDS_TABLE = `
  CREATE TABLE IF NOT EXISTS task_front_cards (
    task_id TEXT PRIMARY KEY,
    card_id TEXT NOT NULL
  ) WITHOUT ROWID;
`;

export function createTaskFrontCardsTable(db: AppDatabase): void {
  db.exec(TASK_FRONT_CARDS_TABLE);
}
