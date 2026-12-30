import { readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { KnowledgeStore } from "../../src/core/storage/knowledgeStore";

const DUMP = join(import.meta.dirname, "../fixtures/knowledge-fork-schema-7/directions.sql");

/**
 * Leaves in `dir` the knowledge collection an earlier fork build saved at
 * its schema 7 (tests/fixtures/knowledge-fork-schema-7): upstream's tables,
 * the direction tables with that build's rows and columns, no
 * `direction_words`, and version 7 in its history.
 */
export function forkSchema7Collection(dir: string): void {
  KnowledgeStore.open(dir).close();
  const db = new Database(join(dir, "knowledge.db"));
  try {
    db.exec(`DROP TABLE direction_model; DROP TABLE direction_words; DROP TABLE direction_until; DROP TABLE direction_heard;
      DROP TABLE direction_history; DROP TABLE directions;`);
    db.exec(readFileSync(DUMP, "utf8"));
    // That build knew upstream's first six versions, and its own seventh.
    db.exec("DELETE FROM schema_migrations WHERE version > 6");
    db.prepare("INSERT INTO schema_migrations (version) VALUES (7)").run();
  } finally {
    db.close();
  }
}
