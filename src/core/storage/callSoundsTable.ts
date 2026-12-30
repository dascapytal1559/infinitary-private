import type { AppDatabase } from "./db";
import { prepared } from "./statements";

/**
 * This fork's own table (FORK.md, "Call sound"): one row per call whose
 * sound was kept, which `CallSounds` (`../call/callSounds.ts`) alone writes.
 * It is made outside `MIGRATIONS`, as `call_words` is, so upstream's next
 * migration number stays upstream's.
 *
 * The row is written before the call's file, with `whole` at 0, and `whole`
 * turns 1 only once the file closed with everything in it: a crash or a
 * failed write needs no write of its own to read as incomplete.
 */
// i18n-exempt: SQL, never shown to a person
const CALL_SOUNDS_TABLE = `
  CREATE TABLE IF NOT EXISTS call_sounds (
    call_id TEXT PRIMARY KEY,
    started_at INTEGER NOT NULL,
    whole INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID;
`;

export function createCallSoundsTable(db: AppDatabase): void {
  db.exec(CALL_SOUNDS_TABLE);
}

export type CallSoundRow = { callId: string; startedAt: number; whole: boolean };

export function keepCallSound(db: AppDatabase, callId: string, startedAt: number): void {
  // i18n-exempt: SQL, never shown to a person
  prepared(db, "INSERT OR IGNORE INTO call_sounds (call_id, started_at) VALUES (?, ?)").run(
    callId,
    startedAt,
  );
}

export function keepCallSoundWhole(db: AppDatabase, callId: string): void {
  // i18n-exempt: SQL, never shown to a person
  prepared(db, "UPDATE call_sounds SET whole = 1 WHERE call_id = ?").run(callId);
}

export function removeCallSound(db: AppDatabase, callId: string): void {
  // i18n-exempt: SQL, never shown to a person
  prepared(db, "DELETE FROM call_sounds WHERE call_id = ?").run(callId);
}

export function callSoundRows(db: AppDatabase): CallSoundRow[] {
  const rows = prepared(
    db,
    // i18n-exempt: SQL, never shown to a person
    "SELECT call_id AS callId, started_at AS startedAt, whole FROM call_sounds",
  ).all() as { callId: string; startedAt: number; whole: number }[];
  return rows.map((row) => ({ ...row, whole: row.whole === 1 }));
}
