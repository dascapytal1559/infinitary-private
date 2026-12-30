import { randomUUID } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  type Stats,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  zstdCompress as compressed,
  constants,
  zstdDecompress as decompressed,
  zstdDecompressSync,
} from "node:zlib";

/**
 * The compressed form of a closed task's conversation files, and the one way
 * to open either form (docs/task-retention.md, "Closed conversations,
 * compressed"). A file is named as the plain one with `.zst` after it, holds
 * that file's bytes and nothing else, and keeps its modification time, so
 * `zstd -d --long=27` reads it with no Infinitary.
 *
 * A reader never meets the compressed form on its own: listing a folder's
 * sessions (`sessionReader.ts`) writes the plain files back first, so every
 * path, offset and picture place a reader keeps means what it did. Where both
 * forms stand, as after a stop partway, the plain one is the conversation.
 *
 * Only Node's own imports: the offline scripts load this file through Node's
 * type stripping.
 */

export const PACKED_SUFFIX = ".zst";

const SESSION_SUFFIX = ".jsonl";

/** What a file is written under until it is whole; one a stop left is removed by the next pass. */
export const PART_SUFFIX = ".part";

/**
 * How far back a repeat is found. A conversation carries the same text again
 * each time it is resumed or folded, megabytes apart, which is most of what
 * compression saves. A reader has to allow the same distance.
 */
const WINDOW_LOG = 27;

/** What a conversation is compressed with, as plain data the pass's thread is handed. */
export const PACKING = {
  params: {
    [constants.ZSTD_c_compressionLevel]: 9,
    [constants.ZSTD_c_windowLog]: WINDOW_LOG,
    [constants.ZSTD_c_enableLongDistanceMatching]: 1,
    [constants.ZSTD_c_checksumFlag]: 1,
  },
};

export const UNPACKING = { params: { [constants.ZSTD_d_windowLogMax]: WINDOW_LOG } };

export function packedPathOf(path: string): string {
  return `${path}${PACKED_SUFFIX}`;
}

export function isPacked(path: string): boolean {
  return path.endsWith(`${SESSION_SUFFIX}${PACKED_SUFFIX}`);
}

/** The name a conversation's file goes by in either form: a packed one's without its suffix. */
export function plainNameOf(path: string): string {
  return isPacked(path) ? path.slice(0, -PACKED_SUFFIX.length) : path;
}

/** The bytes of a conversation file in either form, as the plain one holds them. */
export function savedBytes(path: string): Buffer {
  const bytes = readFileSync(path);
  return isPacked(path) ? zstdDecompressSync(bytes, UNPACKING) : bytes;
}

/** `savedBytes`, off the thread that asks. */
export async function savedBytesAhead(path: string): Promise<Buffer> {
  const bytes = await readFile(path);
  return isPacked(path) ? promisify(decompressed)(bytes, UNPACKING) : bytes;
}

export function packedBytes(plain: Buffer): Promise<Buffer> {
  // Only the call that does not wait has to be told the size, or a short file asks its reader for the whole
  // window. Named first, since Node's types leave the option out.
  const options = { ...PACKING, pledgedSrcSize: plain.length };
  return promisify(compressed)(plain, options);
}

/** What a packed conversation begins with, as far as its first bytes tell. */
export function packedStart(head: Buffer): Buffer {
  return zstdDecompressSync(head, { ...UNPACKING, finishFlush: constants.ZSTD_e_continue });
}

/**
 * A folder's conversation files, sidecars included, by the path each has in
 * its plain form, whether or not it stands in it; none when the folder is
 * missing. It writes nothing, for a pass over many tasks.
 */
export function plainPathsIn(dir: string): string[] {
  return plainPathsOf(dir, namesOf(dir));
}

function plainPathsOf(dir: string, names: readonly string[]): string[] {
  const plain = names.map(plainNameOf).filter((name) => name.endsWith(SESSION_SUFFIX));
  return [...new Set(plain)].map((name) => join(dir, name)).sort();
}

/** The path of a conversation's file that stands now: its plain form, else its packed one; null for neither. */
export function standingForm(path: string): string | null {
  const plain = plainNameOf(path);
  return [plain, packedPathOf(plain)].find(stands) ?? null;
}

/** Whether the conversation at `path` is on this disk, written back to `path` first when it is packed. */
export function openable(path: string): boolean {
  if (awaitsUnpacking(path)) unpack(path, savedBytes(packedPathOf(path)));
  return stands(path);
}

/** `plainPathsIn`, each written back first where it stands only packed, so every path opens. */
export function openedPathsIn(dir: string): string[] {
  const names = namesOf(dir);
  for (const name of packedOnlyIn(names)) openable(join(dir, name));
  return plainPathsOf(dir, names);
}

/**
 * Writes a folder's packed conversations back before they are read, with the
 * reading, decompressing and writing off the thread that asks. The folder is
 * listed at once, so a start with none to write back waits on no disk.
 */
export async function unpackSessionsAhead(dir: string): Promise<void> {
  for (const name of packedOnlyIn(namesOf(dir))) await unpackAhead(join(dir, name));
}

async function unpackAhead(path: string): Promise<void> {
  const packed = packedPathOf(path);
  // Its own name, since two readers may write the same file back at once.
  const part = `${path}.${randomUUID()}${PART_SUFFIX}`;
  try {
    // Again when the packed file was written anew meanwhile, as when words from outside in it came due.
    while (awaitsUnpacking(path)) {
      const was = await stat(packed);
      const bytes = await savedBytesAhead(packed);
      await writeFile(part, bytes, { mode: was.mode & 0o777, flush: true });
      await utimes(part, was.atime, was.mtime);
      if (awaitsUnpacking(path) && isUnchanged(packed, was)) changeForm(part, path, packed);
    }
  } catch (caught) {
    // Another reader wrote it back meanwhile.
    if ((caught as NodeJS.ErrnoException).code !== "ENOENT") throw caught;
  } finally {
    await rm(part, { force: true });
  }
}

/** The plain names of the files that stand only packed. */
function packedOnlyIn(names: readonly string[]): string[] {
  const held = new Set(names);
  return names
    .filter(isPacked)
    .map(plainNameOf)
    .filter((name) => !held.has(name));
}

/** Puts a packed conversation's plain file in place and lets the packed one go. A part file a failure leaves is removed by the next pass. */
function unpack(path: string, bytes: Buffer): void {
  const packed = packedPathOf(path);
  const { mode, atime, mtime } = statSync(packed);
  const part = `${path}${PART_SUFFIX}`;
  // Flushed, since the packed file goes once this one has its name.
  writeFileSync(part, bytes, { mode: mode & 0o777, flush: true });
  utimesSync(part, atime, mtime);
  changeForm(part, path, packed);
}

/**
 * Whether the conversation at `path` still stands only packed. A plain file
 * is never written over: another reader may have written it back first, and a
 * reopened task may have added to it since. Nothing may yield between this
 * look and the rename.
 */
function awaitsUnpacking(path: string): boolean {
  const packed = packedPathOf(path);
  return isPacked(packed) && !stands(path) && stands(packed);
}

/** Whether the file at `path` is the one it `was`, with nothing written to it since. */
export function isUnchanged(
  path: string,
  was: Pick<Stats, "ino" | "size" | "mtimeMs" | "ctimeMs">,
): boolean {
  const now = statSync(path, { throwIfNoEntry: false });
  return (
    now !== undefined &&
    now.ino === was.ino &&
    now.size === was.size &&
    now.mtimeMs === was.mtimeMs &&
    now.ctimeMs === was.ctimeMs
  );
}

/** Gives a whole part file its name, then lets the file in the other form go. */
export function changeForm(part: string, name: string, other: string): void {
  renameSync(part, name);
  unlinkSync(other);
}

function stands(path: string): boolean {
  return existsSync(path);
}

function namesOf(dir: string): string[] {
  try {
    return dir ? readdirSync(dir) : [];
  } catch (caught) {
    if ((caught as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw caught;
  }
}
