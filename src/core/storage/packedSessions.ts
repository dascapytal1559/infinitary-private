import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  type Stats,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { lstat, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { promisify } from "node:util";
import { constants, zstdDecompress as decompressed, zstdDecompressSync } from "node:zlib";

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

/** A part file's name (`partPathOf`), and no other file's: only these are ever removed as left over. */
export const PART_NAME = /\.jsonl(?:\.zst)?\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.part$/;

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

/** A Zstandard frame's magic number and the longest header after it. */
export const LONGEST_HEADER = 18;

/**
 * Every reader of a packed file holds the conversation whole, so a longer one
 * is never packed, and a file that claims to be one is refused where it
 * stands. The longest of 9,639 conversations on one busy record held 164 MB.
 */
export const LONGEST_PACKABLE = 256 * 1024 * 1024;

/** Zstandard adds at most a 256th to bytes it cannot shorten (`ZSTD_COMPRESSBOUND`). */
export const LONGEST_PACKED = LONGEST_PACKABLE + LONGEST_PACKABLE / 256;

export const UNPACKING = {
  params: { [constants.ZSTD_d_windowLogMax]: WINDOW_LOG },
  maxOutputLength: LONGEST_PACKABLE,
};

/** What tells a file from the same one written to since, or another put in its place. */
export type FileFacts = Pick<Stats, "ino" | "size" | "mtimeMs" | "ctimeMs">;

/** What the conversation at `path` is written under until it is whole, a name no other writer has. */
export function partPathOf(path: string): string {
  return `${path}.${randomUUID()}.part`;
}

export function isPart(name: string): boolean {
  return PART_NAME.test(name);
}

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

/** The path of the same conversation in its other form; null for a file that is no conversation. */
function otherFormOf(path: string): string | null {
  if (isPacked(path)) return plainNameOf(path);
  return path.endsWith(SESSION_SUFFIX) ? packedPathOf(path) : null;
}

/**
 * Points a file named before it changed form at the form that stands now:
 * its place in the record (`path`) and on the disk (`abs`) both. False when
 * nothing stands in the other form either. One turn lets a form go and
 * another reads the name, so a copy of the record that took a missing file
 * for a removed one would be left with neither.
 */
export function followForm(file: { path: string; abs: string }): boolean {
  const abs = otherFormOf(file.abs);
  const path = otherFormOf(file.path);
  if (!abs || !path || !factsAt(abs)?.isFile()) return false;
  file.abs = abs;
  file.path = path;
  return true;
}

/** The bytes of a conversation file in either form, as the plain one holds them. */
export function savedBytes(path: string): Buffer {
  if (isPacked(path)) refuseLonger(path, factsAt(path));
  const bytes = readFileSync(path);
  return isPacked(path) ? zstdDecompressSync(bytes, UNPACKING) : bytes;
}

/** `savedBytes`, off the thread that asks. */
export async function savedBytesAhead(path: string): Promise<Buffer> {
  if (isPacked(path)) refuseLonger(path, await lstat(path));
  const bytes = await readFile(path);
  return isPacked(path) ? promisify(decompressed)(bytes, UNPACKING) : bytes;
}

function refuseLonger(path: string, facts: Stats | undefined): void {
  if (facts && facts.size > LONGEST_PACKED)
    throw new Error(`${path} is longer than any conversation is compressed to`);
}

/**
 * How many bytes a packed file holds in its plain form, which its first
 * `LONGEST_HEADER` bytes say (RFC 8878, 3.1.1.1); null where the program that
 * compressed it left that out.
 */
export function packedLength(head: Buffer): number | null {
  const described = head.readUInt8(4);
  const single = (described >> 5) & 1;
  const at = 6 - single + ([0, 1, 2, 4][described & 3] ?? 0);
  switch (described >> 6) {
    case 3:
      return Number(head.readBigUInt64LE(at));
    case 2:
      return head.readUInt32LE(at);
    case 1:
      return head.readUInt16LE(at) + 256;
    default:
      return single ? head.readUInt8(at) : null;
  }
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

/** Whether a folder holds a conversation that stands only packed, told without writing anything. */
export function hasPacked(dir: string): boolean {
  return plainPathsIn(dir).some((path) => isPacked(standingForm(path) ?? ""));
}

/** The path of a conversation's file that stands now: its plain form, else its packed one; null for neither. */
export function standingForm(path: string): string | null {
  const plain = plainNameOf(path);
  if (existsSync(plain)) return plain;
  const packed = packedPathOf(plain);
  return isPacked(packed) && factsAt(packed)?.isFile() ? packed : null;
}

/** Whether the conversation at `path` is on this disk, written back to `path` first when it is packed. */
export function openable(path: string): boolean {
  const packed = awaitsUnpacking(path);
  if (packed) unpack(path, packed);
  return standingForm(path) === path;
}

/** `plainPathsIn`, each written back first where it stands only packed, so every path opens. */
export function openedPathsIn(dir: string): string[] {
  const names = namesOf(dir);
  for (const name of packedOnlyIn(dir, names)) openable(join(dir, name));
  return plainPathsOf(dir, names);
}

/** Each conversation being written back now, so readers that ask at once share one write. */
const unpacking = new Map<string, Promise<void>>();

/** The folders under which nothing is written back any more (`endUnpacking`). */
const ended = new Set<string>();

/**
 * Writes a folder's packed conversations back before they are read, with the
 * reading, decompressing and writing off the thread that asks. The folder is
 * listed at once, so a start with none to write back waits on no disk.
 */
export async function unpackSessionsAhead(dir: string): Promise<void> {
  for (const name of packedOnlyIn(dir, namesOf(dir))) {
    const path = join(dir, name);
    let writing = unpacking.get(path);
    if (!writing) {
      writing = unpackAhead(path).finally(() => unpacking.delete(path));
      unpacking.set(path, writing);
    }
    await writing;
  }
}

/**
 * Refuses every later write under `root` that would bring a conversation
 * back, and settles once those under way have ended: a move of the record
 * copies its files one last time after this, and fails over one that goes.
 */
export async function endUnpacking(root: string): Promise<void> {
  ended.add(root);
  const under = [...unpacking].filter(([path]) => path.startsWith(root + sep));
  await Promise.allSettled(under.map(([, writing]) => writing));
}

/** A record opened again in this process is read as before. */
export function beginUnpacking(root: string): void {
  ended.delete(root);
}

async function unpackAhead(path: string): Promise<void> {
  const packed = packedPathOf(path);
  const part = partPathOf(path);
  try {
    // Again when the packed file was put there anew meanwhile.
    while (awaitsUnpacking(path)) {
      const was = await lstat(packed);
      await writeFile(part, await savedBytesAhead(packed), partOptions(was));
      await utimes(part, was.atime, was.mtime);
      const written = await lstat(part);
      if (awaitsUnpacking(path) && isUnchanged(packed, was))
        changeForm(part, written, path, packed);
      else await rm(part);
    }
  } catch (caught) {
    // A reader that could not wait wrote it back meanwhile, and the packed file went with that.
    if ((caught as NodeJS.ErrnoException).code !== "ENOENT" || standingForm(path) !== path)
      throw caught;
  } finally {
    await rm(part, { force: true });
  }
}

/** The plain names of the files that stand only packed. */
function packedOnlyIn(dir: string, names: readonly string[]): string[] {
  return names
    .filter(isPacked)
    .map(plainNameOf)
    .filter((name) => awaitsUnpacking(join(dir, name)));
}

/** Puts a packed conversation's plain file in place and lets the packed one go. */
function unpack(path: string, was: Stats): void {
  const packed = packedPathOf(path);
  const part = partPathOf(path);
  try {
    writeFileSync(part, savedBytes(packed), partOptions(was));
    utimesSync(part, was.atime, was.mtime);
    if (!isUnchanged(packed, was)) throw new Error(`${packed} changed while it was read`);
    changeForm(part, factsAt(part), path, packed);
  } finally {
    rmSync(part, { force: true });
  }
}

/** New, so nothing already there is written through, and flushed, since the other form goes once this one has its name. */
function partOptions(was: Stats) {
  return { mode: was.mode & 0o777, flag: "wx", flush: true };
}

/**
 * The packed file of a conversation that still stands only packed. Whatever has
 * the plain name, a link included, is never written over: another reader may
 * have written it back first, and a reopened task may have added to it since.
 * One reached through a link in its sessions folder or its task's is another
 * record's, and stays as it is. Nothing may yield between this look and the
 * rename.
 */
function awaitsUnpacking(path: string): Stats | undefined {
  const packed = packedPathOf(path);
  const facts = isPacked(packed) && !factsAt(path) ? factsAt(packed) : undefined;
  if (!facts?.isFile()) return undefined;
  const sessions = dirname(path);
  if (![sessions, dirname(sessions)].every((dir) => factsAt(dir)?.isDirectory())) return undefined;
  for (const root of ended)
    if (path.startsWith(root + sep))
      throw new Error("This record is closing, so its compressed conversations stay as they are");
  return facts;
}

/** Whether the file at `path` is the one it `was`, with nothing written to it since. */
export function isUnchanged(path: string, was: FileFacts): boolean {
  const now = factsAt(path);
  return (
    now !== undefined &&
    now.ino === was.ino &&
    now.size === was.size &&
    now.mtimeMs === was.mtimeMs &&
    now.ctimeMs === was.ctimeMs
  );
}

/** Gives the part file that was `written` its name, then lets the file in the other form go. */
export function changeForm(
  part: string,
  written: FileFacts | undefined,
  name: string,
  other: string,
): void {
  if (!written || !isUnchanged(part, written))
    throw new Error(`${part} changed after it was written`);
  renameSync(part, name);
  unlinkSync(other);
}

/** What stands at `path`, a link as itself; undefined for nothing, or what cannot be looked at, as `existsSync` answers. */
function factsAt(path: string): Stats | undefined {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
}

function namesOf(dir: string): string[] {
  try {
    return dir ? readdirSync(dir) : [];
  } catch (caught) {
    if ((caught as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw caught;
  }
}
