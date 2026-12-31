import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Advance this boundary before any incompatible non-database format is written. */
export const PERSISTED_FORMAT_REVISION = 1;
export const SAVED_DATA_REFUSAL_TITLE = "This version cannot open your saved work";
export const SAVED_DATA_REFUSAL_MESSAGE =
  "Your saved work was opened by a newer version of Infinitary. Keep or reinstall a compatible alpha version, or wait for a compatible stable version. Your saved work has not been changed.";

export class UnsupportedSavedDataError extends Error {
  readonly code = "unsupported-saved-data";
  // A field of its own: Node's type stripping, which loads this for an offline script, takes no parameter property.
  readonly reason: "database" | "persisted-format";
  constructor(reason: "database" | "persisted-format") {
    super(SAVED_DATA_REFUSAL_MESSAGE);
    this.reason = reason;
    this.name = "UnsupportedSavedDataError";
  }
}

/** The marker's place in the record. */
export const FORMAT_FILE = "saved-data-format.json";

/**
 * The marker's optional third key, there while conversations may stand
 * compressed (docs/saved-data/compressed-conversations.md). A key and not a
 * new revision: every build that cannot read the form refuses a key it does
 * not know, and upstream's next revision stays upstream's to define.
 */
const COMPRESSED = { conversations: "compressed" } as const;

/** Missing is the supported legacy format; malformed or unknown is never guessed. */
export function assertPersistedFormatsSupported(userDataDir: string): void {
  marksCompressed(userDataDir);
}

/** Whether the record says its conversations may stand compressed, which keeps out every build that cannot read them. */
export function marksCompressed(userDataDir: string): boolean {
  const marker = markerIn(userDataDir);
  return marker !== undefined && saysCompressed(marker);
}

/** `marksCompressed`, of a marker's text already read. */
export function saysCompressed(marker: string): boolean {
  try {
    const { schemaVersion, revision, ...rest } = JSON.parse(marker);
    const added = JSON.stringify(rest);
    const compressed = added === JSON.stringify(COMPRESSED);
    if (
      schemaVersion !== 1 ||
      revision !== PERSISTED_FORMAT_REVISION ||
      (!compressed && added !== "{}")
    ) {
      throw new Error("unsupported format");
    }
    return compressed;
  } catch {
    throw new UnsupportedSavedDataError("persisted-format");
  }
}

/** The marker's text; undefined where none stands. One that cannot be read may keep a build out, so it is never taken for a missing one. */
function markerIn(userDataDir: string): string | undefined {
  try {
    return readFileSync(join(userDataDir, FORMAT_FILE), "utf8");
  } catch (caught) {
    if ((caught as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new UnsupportedSavedDataError("persisted-format");
  }
}

/**
 * Says whether conversations may stand compressed: raised before the first
 * one is, and taken back only once every one is plain again.
 */
export function markCompressed(userDataDir: string, compressed: boolean): void {
  if (marksCompressed(userDataDir) !== compressed)
    writeMarker(userDataDir, compressed ? COMPRESSED : {});
}

/** Only after compatibility succeeds and database initialization completes. */
export function recordPersistedFormat(userDataDir: string): void {
  if (markerIn(userDataDir) === undefined) writeMarker(userDataDir, {});
}

function writeMarker(userDataDir: string, added: Partial<typeof COMPRESSED>): void {
  const path = join(userDataDir, FORMAT_FILE);
  // A name nothing has: a link left under one that can be guessed would be written through.
  const pending = `${path}.${randomUUID()}.tmp`;
  const marker = { schemaVersion: 1, revision: PERSISTED_FORMAT_REVISION, ...added };
  try {
    writeFileSync(pending, `${JSON.stringify(marker)}\n`, { mode: 0o600, flag: "wx", flush: true });
    renameSync(pending, path);
  } finally {
    rmSync(pending, { force: true });
  }
}
