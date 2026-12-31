import { randomUUID } from "node:crypto";
import {
  lstatSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  type Stats,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { lstat, open, readFile, rm, utimes, writeFile } from "node:fs/promises";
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
const PART_NAME = /\.jsonl(?:\.zst)?\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.part$/;

/** A file directly in a task's sessions folder, by its place in the record: only there does a conversation change form. */
const IN_SESSIONS = /^crewmates\/[^/]+\/sessions\/[^/]+$/;

/** A task's folder of conversations, what it stands in, and each file directly in it. */
const TO_CONVERSATION = /^crewmates(?:\/[^/]+(?:\/sessions(?:\/[^/]+)?)?)?$/;

/** A part file's place in the record. The same name anywhere else is some other file's, and is the record's. */
export const PART_PLACE = new RegExp(`${IN_SESSIONS.source.slice(0, -1)}${PART_NAME.source}`);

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

/** `isPart`, by the file's place in the record. */
export function isRecordPart(path: string): boolean {
  return PART_PLACE.test(path);
}

export function packedPathOf(path: string): string {
  return `${path}${PACKED_SUFFIX}`;
}

export function isPacked(path: string): boolean {
  return path.endsWith(`${SESSION_SUFFIX}${PACKED_SUFFIX}`);
}

/** `isPacked`, by the file's place in the record: any other compressed file is the record's own, and keeps no build out. */
export function isRecordPacked(path: string): boolean {
  return IN_SESSIONS.test(path) && isPacked(path);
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
  if (!IN_SESSIONS.test(file.path)) return false;
  const abs = otherFormOf(file.abs);
  const path = otherFormOf(file.path);
  if (!abs || !path || !factsAt(abs)?.isFile()) return false;
  file.abs = abs;
  file.path = path;
  return true;
}

/** Whether nothing stands at `path`; what cannot be looked at throws, since it may stand. */
export function isGone(path: string): boolean {
  return factsAt(path) === undefined;
}

/**
 * Whether a look at `path` in the record that failed with `caught` may have
 * missed a conversation that stands. A list of the record that left one out
 * would take it from the copy made by that list.
 */
export function mayMissConversation(path: string, caught: unknown): boolean {
  const { code } = caught as NodeJS.ErrnoException;
  return TO_CONVERSATION.test(path) && code !== "ENOENT" && code !== "ENOTDIR";
}

/** A form changes at most once a day by itself, so a file missing this often is missing for another reason. */
const MOST_READS = 3;

/**
 * What `read` makes of a listed file in the form it has now (`followForm`);
 * null once neither form stands. Any other failure is thrown: a copy told
 * that a file went because the disk was full or the file could not be read
 * would let go of the good one it has.
 */
export async function readStanding<T>(
  file: { path: string; abs: string },
  read: (abs: string) => Promise<T>,
): Promise<T | null> {
  for (let reads = 1; ; reads += 1) {
    try {
      return await read(file.abs);
    } catch (caught) {
      if ((caught as NodeJS.ErrnoException).code !== "ENOENT" || reads === MOST_READS) throw caught;
      if (isGone(file.abs) && !followForm(file)) return null;
    }
  }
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

/**
 * What opening a compressed file answers when its own bytes are cut short or
 * changed. The decoder names its other failures alike, a shortage of memory
 * among them (`ZSTD_error_memory_allocation`), so each code stands here by name.
 */
const DAMAGE = new Set([
  "Z_BUF_ERROR",
  "ERR_BUFFER_TOO_LARGE",
  "ZSTD_error_prefix_unknown",
  "ZSTD_error_version_unsupported",
  "ZSTD_error_frameParameter_unsupported",
  "ZSTD_error_frameParameter_windowTooLarge",
  "ZSTD_error_corruption_detected",
  "ZSTD_error_checksum_wrong",
  "ZSTD_error_dictionary_corrupted",
  "ZSTD_error_dictionary_wrong",
  "ZSTD_error_dstSize_tooSmall",
  "ZSTD_error_srcSize_wrong",
]);

/**
 * Whether `savedBytesAhead` read the whole file and its bytes open as no
 * conversation, as they would on every try, unlike a failure that may pass.
 */
export function isDamage(caught: unknown): boolean {
  return DAMAGE.has(String((caught as NodeJS.ErrnoException)?.code));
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

/**
 * The path of a conversation's file that stands now: its plain form, else its
 * packed one; null for neither. A plain form that cannot be looked at throws:
 * the packed one can be older than it.
 */
export function standingForm(path: string): string | null {
  const plain = plainNameOf(path);
  if (statSync(plain, { throwIfNoEntry: false })?.isFile()) return plain;
  const packed = packedPathOf(plain);
  return isPacked(packed) && factsAt(packed)?.isFile() ? packed : null;
}

/**
 * Which of a conversation's two forms holds every word of the other, so only
 * the other may go; null where each has words of its own. The plain one does
 * after a stop partway or a reopened task. A standby copy brings a compressed
 * one before it lets an older plain one go, and may take over between the two.
 * `packed` is what the compressed one opens as, `size` the plain one's length
 * and `start` its bytes as far as the two can share them: a reopened task's
 * can be of any length, so nothing reads it further.
 */
export function fullerForm(start: Buffer, size: number, packed: Buffer): "plain" | "packed" | null {
  if (!start.equals(packed.subarray(0, size))) return null;
  return size >= packed.length ? "plain" : "packed";
}

/** `fullerForm` of the plain file at `path`, read away from the main thread. */
export async function fullerFormAhead(path: string, packed: Buffer) {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const start = Buffer.alloc(Math.min(size, packed.length));
    // One read may answer with less than it was asked for, and bytes never read are no words.
    for (let at = 0; at < start.length; ) {
      const { bytesRead } = await file.read(start, at, start.length - at, at);
      if (bytesRead === 0) throw new Error(`${path} ended before its length as it was read`);
      at += bytesRead;
    }
    return fullerForm(start, size, packed);
  } finally {
    await file.close();
  }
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
    for (let was = awaitsUnpacking(path); was; was = awaitsUnpacking(path)) {
      const bytes = await savedBytesAhead(packed);
      // Its folder too can have become a link meanwhile, through which nothing is written.
      if (!awaitsUnpacking(path) || !isUnchanged(packed, was)) continue;
      await writeFile(part, bytes, partOptions(was));
      assertSame(part, await readFile(part), bytes);
      await utimes(part, was.atime, was.mtime);
      const written = await lstat(part);
      if (awaitsUnpacking(path) && isUnchanged(packed, was))
        changeForm(part, written, path, packed);
      else await rm(part, { force: true });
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
    const bytes = savedBytes(packed);
    writeFileSync(part, bytes, partOptions(was));
    assertSame(part, readFileSync(part), bytes);
    utimesSync(part, was.atime, was.mtime);
    if (!isUnchanged(packed, was)) throw new Error(`${packed} changed while it was read`);
    changeForm(part, factsAt(part), path, packed);
  } finally {
    rmSync(part, { force: true });
  }
}

function assertSame(part: string, landed: Buffer, bytes: Buffer): void {
  if (!landed.equals(bytes)) throw new Error(`${part} does not read back as the conversation`);
}

/** New, so nothing already there is written through, and flushed, since the other form goes once this one has its name. */
function partOptions(was: Stats) {
  return { mode: was.mode & 0o777, flag: "wx", flush: true };
}

/**
 * The packed file of a conversation that still stands only packed. Whatever has
 * the plain name, a link included, is never written over: another reader may
 * have written it back first, and a reopened task may have added to it since.
 * One reached through a link in a folder above it (`isOwnSessions`) is another
 * record's, and stays as it is. Nothing may yield between this look and the
 * rename.
 */
function awaitsUnpacking(path: string): Stats | undefined {
  const packed = packedPathOf(path);
  const facts = isPacked(packed) && !factsAt(path) ? factsAt(packed) : undefined;
  if (!facts?.isFile()) return undefined;
  if (!isOwnSessions(dirname(path))) return undefined;
  for (const root of ended)
    if (path.startsWith(root + sep))
      throw new Error("This record is closing, so its compressed conversations stay as they are");
  return facts;
}

/** Whether the plain file at `path` is the task's own, neither a link nor another thing that has the name. */
export function isOwnPlain(path: string): boolean {
  return factsAt(path)?.isFile() === true && isOwnSessions(dirname(path));
}

/** Whether a sessions folder, its task's and the one of all tasks are folders themselves: a link leads to another record's files. */
export function isOwnSessions(dir: string): boolean {
  return [dir, dirname(dir), dirname(dirname(dir))].every((each) => factsAt(each)?.isDirectory());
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

/**
 * The name comes before the other form goes: a stop or a failure between the
 * two leaves both forms whole, where the other order would leave neither.
 */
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

/** What stands at `path`, a link as itself; undefined for nothing. A look that fails any other way throws (`isGone`). */
function factsAt(path: string): Stats | undefined {
  return lstatSync(path, { throwIfNoEntry: false });
}

function namesOf(dir: string): string[] {
  try {
    return dir ? readdirSync(dir) : [];
  } catch (caught) {
    if ((caught as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw caught;
  }
}
