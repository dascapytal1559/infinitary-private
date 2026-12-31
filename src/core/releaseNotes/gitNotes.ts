import { ENTRY_KINDS, NOTE_AREAS, type NoteEntry } from "./catalog.ts";

/**
 * The change notes between two commits of a checkout: the one read behind a
 * fork build's What's new log (`fork/change-log.ts`) and the card that lists
 * what a build would bring (`../update/buildChanges.ts`), so the two never
 * tell the same commits differently. The script loads this with Node's type
 * stripping, so imports carry explicit `.ts` specifiers and git arrives as an
 * argument.
 */

export const NOTES_FOLDER = "release-notes/changes";

/** Runs git in the checkout and answers its whole output, untrimmed; `input` is its standard input. */
export type NotesGit = (args: string[], input?: string) => Promise<string>;

export type NotesBetween = {
  /** The notes `to` holds and `from` lacks, with no highlight or picture. */
  entries: NoteEntry[];
  /** How many changes `to` declares internal, with no note to list, that `from` lacks. */
  internal: number;
};

export type NotesReader = (from: string, to: string) => Promise<NotesBetween>;

/** The pairs of commits kept: the update panel offers at most four at once. */
const KEPT_PAIRS = 8;

/** The files at `commit`, by path, without the ones it lacks: one git process for them all. */
async function filesAt(
  git: NotesGit,
  commit: string,
  paths: readonly string[],
): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  if (paths.length === 0) return files;
  // Git gives each file's size in bytes, so the output is cut as bytes, never as characters.
  const read = Buffer.from(
    await git(["cat-file", "--batch"], paths.map((path) => `${commit}:${path}\n`).join("")),
  );
  let at = 0;
  for (const path of paths) {
    const end = read.indexOf("\n", at);
    const header = read.toString("utf8", at, end);
    at = end + 1;
    if (header.endsWith(" missing")) continue;
    const size = Number(header.split(" ").at(-1));
    files.set(path, read.toString("utf8", at, at + size));
    at += size + 1;
  }
  return files;
}

type Declared = { entries: NoteEntry[]; exclusions: { id: string }[] };

function declaredIn(path: string, text: string): Declared {
  const file = JSON.parse(text) as Partial<Declared>;
  const entries = file.entries ?? [];
  for (const { id, kind, title, body, area } of entries)
    if (
      typeof id !== "string" ||
      typeof title !== "string" ||
      !ENTRY_KINDS.includes(kind) ||
      (body !== undefined && typeof body !== "string") ||
      (area !== undefined && !NOTE_AREAS.some((known) => known.id === area))
    )
      throw new Error(`${path} holds a note this copy cannot read`);
  return { entries, exclusions: file.exclusions ?? [] };
}

async function read(git: NotesGit, from: string, to: string): Promise<NotesBetween> {
  const changed = await git([
    ...["diff", "--no-renames", "--name-only", "-z", from, to],
    ...["--", NOTES_FOLDER],
  ]);
  const paths = changed.split("\0").filter(Boolean);
  const at = async (commit: string) =>
    [...(await filesAt(git, commit, paths))].map(([path, text]) => declaredIn(path, text));
  const [before, after] = await Promise.all([at(from), at(to)]);
  const had = new Set(
    before.flatMap(({ entries, exclusions }) => [...entries, ...exclusions].map(({ id }) => id)),
  );
  return {
    entries: after
      .flatMap(({ entries }) => entries)
      .filter(({ id }) => !had.has(id))
      .map(({ id, kind, title, body, area, provenance }) => ({
        ...{ id, kind, title, provenance },
        ...(body === undefined ? {} : { body }),
        ...(area === undefined ? {} : { area }),
      })),
    internal: after.flatMap(({ exclusions }) => exclusions).filter(({ id }) => !had.has(id)).length,
  };
}

/**
 * A reader of one checkout's notes. Two whole commit ids always hold the same
 * notes, so each pair is read once; a read that failed is read again when
 * asked again.
 */
export function createNotesReader(git: NotesGit): NotesReader {
  const kept = new Map<string, Promise<NotesBetween>>();
  return (from, to) => {
    const pair = `${from}..${to}`;
    const known = kept.get(pair);
    if (known) return known;
    const reading = read(git, from, to);
    kept.set(pair, reading);
    reading.catch(() => kept.delete(pair));
    const [oldest] = kept.keys();
    if (kept.size > KEPT_PAIRS && oldest !== undefined) kept.delete(oldest);
    return reading;
  };
}
