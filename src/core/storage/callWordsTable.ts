import type { KeptCall, KeptCallPiece } from "@shared/callWords";
import type { AppDatabase } from "./db";
import { prepared } from "./statements";

/**
 * This fork's own table (FORK.md, "Call words"): one row per stretch of one
 * side's words on a call, which `CallWords` (`../call/callWords.ts`) alone
 * writes. It is made outside `MIGRATIONS`, as `computer_readings` is, so
 * upstream's next migration number stays upstream's; an older build leaves
 * it unread. No published view reads it, so no agent's SQL reaches the words.
 *
 * `call_turn` is the key `captain_asks.call_turn` holds. `at_ms` counts from
 * the call's start and `seq` orders pieces first seen in one millisecond.
 * `length_ms` is how long the call had run when the row was last written.
 */
// i18n-exempt: SQL, never shown to a person
export const CALL_WORDS_TABLE = `
  CREATE TABLE IF NOT EXISTS call_words (
    call_id TEXT NOT NULL,
    piece TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    length_ms INTEGER NOT NULL,
    at_ms INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    who TEXT NOT NULL,
    call_turn TEXT NOT NULL,
    words TEXT NOT NULL,
    cut INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (call_id, piece)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS call_words_started
    ON call_words (started_at, call_id, length_ms);
`;

export function createCallWordsTable(db: AppDatabase): void {
  db.exec(CALL_WORDS_TABLE);
}

export type CallWordRow = {
  callId: string;
  piece: string;
  startedAt: number;
  lengthMs: number;
  atMs: number;
  seq: number;
  who: KeptCallPiece["who"];
  callTurn: string;
  words: string;
  cut: boolean;
};

// i18n-exempt: SQL, never shown to a person
const KEEP = `INSERT INTO call_words
    (call_id, piece, started_at, length_ms, at_ms, seq, who, call_turn, words, cut)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (call_id, piece) DO UPDATE SET
    length_ms = excluded.length_ms,
    call_turn = excluded.call_turn,
    words = excluded.words,
    cut = excluded.cut`;

export function keepCallWord(db: AppDatabase, row: CallWordRow): void {
  prepared(db, KEEP).run(
    row.callId,
    row.piece,
    row.startedAt,
    row.lengthMs,
    row.atMs,
    row.seq,
    row.who,
    row.callTurn,
    row.words,
    row.cut ? 1 : 0,
  );
}

/** The call ran this long: a call's last words are not its end. */
export function keepCallLength(db: AppDatabase, callId: string, lengthMs: number): void {
  // i18n-exempt: SQL, never shown to a person
  prepared(db, "UPDATE call_words SET length_ms = ? WHERE call_id = ?").run(lengthMs, callId);
}

export function removeCallWord(db: AppDatabase, callId: string, piece: string): void {
  // i18n-exempt: SQL, never shown to a person
  overwriting(db, "DELETE FROM call_words WHERE call_id = ? AND piece = ?", callId, piece);
}

export function removeCall(db: AppDatabase, callId: string): void {
  // i18n-exempt: SQL, never shown to a person
  overwriting(db, "DELETE FROM call_words WHERE call_id = ?", callId);
}

export function removeEveryCall(db: AppDatabase): void {
  // i18n-exempt: SQL, never shown to a person
  overwriting(db, "DELETE FROM call_words");
}

/**
 * A delete whose words SQLite also overwrites with zeros: without
 * `secure_delete` they stay readable in the file's free space, which the
 * nightly copy takes with the rest.
 */
function overwriting(db: AppDatabase, sql: string, ...values: string[]): void {
  const before = db.pragma("secure_delete", { simple: true }) as number;
  // i18n-exempt: SQL, never shown to a person
  db.pragma("secure_delete = ON");
  try {
    prepared(db, sql).run(...values);
  } finally {
    db.pragma(`secure_delete = ${before}`);
  }
}

/** Empties the write-ahead log, which still holds pages from before a delete. */
export function emptyWriteAheadLog(db: AppDatabase): void {
  db.pragma("wal_checkpoint(TRUNCATE)");
}

/**
 * Longer than any call lasts, so a call that started before `since` and ran
 * past it is still listed.
 */
const CALL_SPAN_MS = 24 * 60 * 60_000;

/**
 * The calls that kept words from `since` on, oldest first. It reads the index
 * over that stretch alone: Conversation asks often, and the table only grows.
 */
export function keptCalls(db: AppDatabase, since: number): KeptCall[] {
  return prepared(
    db,
    // i18n-exempt: SQL, never shown to a person
    `SELECT call_id AS callId, started_at AS startedAt, MAX(length_ms) AS lengthMs,
       COUNT(*) AS pieces FROM call_words WHERE started_at >= ?
     GROUP BY started_at, call_id ORDER BY started_at, call_id`,
  ).all(Math.max(0, since - CALL_SPAN_MS)) as KeptCall[];
}

/** Whether the call has any words, so a line of its own. */
export function callHasWords(db: AppDatabase, callId: string): boolean {
  // i18n-exempt: SQL, never shown to a person
  return (
    prepared(db, "SELECT 1 FROM call_words WHERE call_id = ? LIMIT 1").get(callId) !== undefined
  );
}

export function keptCallPieces(db: AppDatabase, callId: string): KeptCallPiece[] {
  const rows = prepared(
    db,
    // i18n-exempt: SQL, never shown to a person
    `SELECT who, words AS text, at_ms AS atMs, cut FROM call_words
     WHERE call_id = ? ORDER BY at_ms, seq`,
  ).all(callId) as { who: KeptCallPiece["who"]; text: string; atMs: number; cut: number }[];
  return rows.map(({ cut, ...piece }) => ({ ...piece, ...(cut ? { cut: true as const } : {}) }));
}
