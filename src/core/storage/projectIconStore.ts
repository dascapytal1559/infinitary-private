import type { AppDatabase } from "./db";

/**
 * Each project's and project group's optional icon (docs/crew-orbits.md,
 * "Project suns"), this store its one writer. A group's row is kept under
 * `groupIconKey`, a project's under its id. A project's row without a picture
 * remembers only that the first mate was already asked for one, so it is asked
 * once per project.
 */
export class ProjectIconStore {
  constructor(private readonly db: AppDatabase) {}

  /** The picture's hash by project id or group key, for the board. */
  hashes(): Map<string, string> {
    const rows = this.db
      // i18n-exempt: SQL, never shown to a person
      .prepare("SELECT project_id, hash FROM project_icons WHERE hash IS NOT NULL")
      .all() as { project_id: string; hash: string }[];
    return new Map(rows.map((row) => [row.project_id, row.hash]));
  }

  read(hash: string): Buffer | undefined {
    // i18n-exempt: SQL, never shown to a person
    const row = this.db.prepare("SELECT png FROM project_icons WHERE hash = ?").get(hash) as
      | { png: Uint8Array }
      | undefined;
    return row ? Buffer.from(row.png) : undefined;
  }

  set(key: string, icon: { hash: string; png: Buffer } | null): void {
    this.db
      .prepare(
        // i18n-exempt: SQL, never shown to a person
        `INSERT INTO project_icons (project_id, hash, png) VALUES (?, ?, ?)
         ON CONFLICT (project_id) DO UPDATE SET hash = excluded.hash, png = excluded.png`,
      )
      .run(key, icon?.hash ?? null, icon?.png ?? null);
  }

  /** A deleted group keeps no row. */
  forget(key: string): void {
    // i18n-exempt: SQL, never shown to a person
    this.db.prepare("DELETE FROM project_icons WHERE project_id = ?").run(key);
  }

  asked(): Set<string> {
    const rows = this.db
      // i18n-exempt: SQL, never shown to a person
      .prepare("SELECT project_id FROM project_icons WHERE asked = 1")
      .all() as { project_id: string }[];
    return new Set(rows.map((row) => row.project_id));
  }

  markAsked(projectId: string): void {
    this.db
      .prepare(
        // i18n-exempt: SQL, never shown to a person
        `INSERT INTO project_icons (project_id, asked) VALUES (?, 1)
         ON CONFLICT (project_id) DO UPDATE SET asked = 1`,
      )
      .run(projectId);
  }
}
