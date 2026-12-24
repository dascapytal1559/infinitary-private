import type { AppDatabase } from "./db";

/** Adds the column unless the table has it, and says whether it added it. */
export function addColumn(db: AppDatabase, table: string, column: string, type: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (columns.some((existing) => existing.name === column)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  return true;
}
