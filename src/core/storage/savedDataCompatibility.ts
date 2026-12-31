import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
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

const FORMAT_FILE = "saved-data-format.json";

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
  const path = join(userDataDir, FORMAT_FILE);
  if (!existsSync(path)) return false;
  try {
    const { schemaVersion, revision, ...rest } = JSON.parse(readFileSync(path, "utf8"));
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
  if (!existsSync(join(userDataDir, FORMAT_FILE))) writeMarker(userDataDir, {});
}

function writeMarker(userDataDir: string, added: Partial<typeof COMPRESSED>): void {
  const path = join(userDataDir, FORMAT_FILE);
  const pending = `${path}.tmp`;
  const marker = { schemaVersion: 1, revision: PERSISTED_FORMAT_REVISION, ...added };
  writeFileSync(pending, `${JSON.stringify(marker)}\n`, { mode: 0o600, flush: true });
  renameSync(pending, path);
}
