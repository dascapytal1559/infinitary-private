#!/usr/bin/env node
/**
 * Writes every compressed conversation back as the plain file it was
 * (docs/saved-data/compressed-conversations.md), so a version of the app that
 * reads only plain ones shows them all, and only then lets such a version open
 * the record again. Quit the app and its background copy first, since it
 * refuses to start beside either, and leave room for the plain files.
 *
 *   node scripts/unpack-conversations.ts [--user-data <dir>]
 *
 * A file that cannot be read back, is reached through a link, or whose plain
 * name something else has stays compressed and is named, as is a task's folder
 * that cannot be listed or a conversation whose two forms each have words of
 * their own, and the command then answers exit code 1 and still keeps older
 * versions out. So it does, with nothing changed, when it cannot list the data
 * folder or its tasks, when one of the folders it works in is a link, when it
 * cannot tell whether the app runs, and on a standby copy with a change still
 * to be finished.
 */

import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readlinkSync,
  readSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromiumHolderNamed, lockFolder, windowsLockHeld } from "../src/core/helper/lock.ts";
import { acquireMoveLock, moveLockPathFor, releaseMoveLock } from "../src/core/storage/moveLock.ts";
import {
  fullerForm,
  isGone,
  isOwnPlain,
  openable,
  packedPathOf,
  plainPathsIn,
  savedBytes,
} from "../src/core/storage/packedSessions.ts";
import { markCompressed } from "../src/core/storage/savedDataCompatibility.ts";
import { defaultUserDataDir } from "./dispatch-corpus/userData.ts";

type Unpacked = { restored: number; failed: string[] };

export function unpackConversations(userData: string): Unpacked {
  const record = recordAt(userData);
  // Before anything is made beside or in it: a mistyped folder is refused, not created.
  readdirSync(record);
  const letGo = keepAppsOut(record);
  try {
    const first = writeAllBack(record);
    if (first.failed.length > 0) return first;
    // The disk's own word that all of them stand plain, while no older version can open the record yet.
    const last = writeAllBack(record);
    if (last.failed.length === 0) markCompressed(record, false);
    return { restored: first.restored + last.restored, failed: last.failed };
  } finally {
    letGo();
  }
}

/** A standby copy's place in the work folder that keeps it (`STANDBY_DIR` and `STANDBY_COPY`, src/core/standby/keeper.ts), in any case, as a disk may take it. */
const STANDBY_COPY = /[\\/]standby[\\/]copy$/i;

/** Beside a standby copy, a change the app finishes at its next start (`REDO_FILE` and `FULL_FILE` there), which can bring a compressed conversation back. */
const UNFINISHED = ["redo.json", "full.json"];

/**
 * The record's folder. A standby copy's is its own place, whatever name it was
 * asked for by, since the locks and the changes to finish are found from
 * there; one whose place does not say which work folder keeps it is refused.
 */
function recordAt(userData: string): string {
  const asked = resolve(userData);
  const above = STANDBY_COPY.test(asked) ? [dirname(asked), dirname(dirname(asked))] : [];
  refuseLinks([asked, ...above]);
  const real = realpathSync.native(asked);
  if (STANDBY_COPY.test(real)) return real;
  const beside = [...UNFINISHED, "state.json"].map((name) => join(dirname(real), name));
  if (basename(real) === "copy" && !beside.every(isGone))
    throw new Error(`${asked} is a standby copy outside the work folder that keeps it`);
  return asked;
}

/**
 * Keeps every version of the app from opening the record, and its background
 * work from changing it, until the answer is called. The app looks for the
 * move's lock before and after it takes its own, so with that lock held first
 * no app is missed between the two looks here.
 */
function keepAppsOut(record: string): () => void {
  const standby = STANDBY_COPY.test(record) ? dirname(record) : null;
  const work = standby ? dirname(standby) : join(record, "work");
  const app = dirname(work);
  refuseLinks([work, join(record, "crewmates")]);
  const move = moveLockPathFor(app);
  if (!acquireMoveLock(move)) throw new Error("this folder is being moved or restored already");
  try {
    refuseOpenApp(app);
    const release = lockFolder(work, { sure: true });
    try {
      const left = standby ? UNFINISHED.filter((name) => !isGone(join(standby, name))) : [];
      if (left.length > 0)
        throw new Error(
          "this copy has a change to finish: start the app on this computer once, quit it, then run this again",
        );
    } catch (caught) {
      release();
      throw caught;
    }
    return () => {
      release();
      releaseMoveLock(move);
    };
  } catch (caught) {
    releaseMoveLock(move);
    throw caught;
  }
}

/** Another folder reached through a link in place of one of these is not the record's to lock or to write in. */
function refuseLinks(folders: string[]): void {
  for (const folder of folders)
    if (!isGone(folder) && !lstatSync(folder).isDirectory())
      throw new Error(`${folder} is not a folder of this record's own`);
}

/** What a lock says, null for none. The app takes one it cannot read for one left behind; here that failure is thrown, since its holder may run. */
function lockAt<T>(path: string, read: (path: string) => T): T | null {
  return isGone(path) ? null : read(path);
}

function refuseOpenApp(app: string): void {
  const open = new Error("the app is open: quit it first");
  if (process.platform === "win32") {
    const lock = join(app, "lockfile");
    if (windowsLockHeld(lock)) throw open;
    lockAt(lock, (path) => closeSync(openSync(path, "r+")));
    return;
  }
  const lock = join(app, "SingletonLock");
  const named = lockAt(lock, (path) => readlinkSync(path));
  if (named === null) return;
  if (chromiumHolderNamed(lock, named, hostname()) !== null) throw open;
  // A computer's name can change while the app runs, and a shared disk holds another computer's lock.
  if (!/^\d+$/.test(named.replace(`${hostname()}-`, "")))
    throw new Error(`${lock} does not say whether the app is open`);
}

function writeAllBack(userData: string): Unpacked {
  const crewmates = join(userData, "crewmates");
  const done = { restored: 0, failed: [] as string[] };
  const attempt = (path: string, work: () => void) => {
    try {
      work();
    } catch {
      done.failed.push(path);
    }
  };
  // Told from the data folder's own list, so a folder that cannot be looked in never reads as one with no tasks.
  const tasks = readdirSync(userData).includes("crewmates")
    ? readdirSync(crewmates, { withFileTypes: true }).filter((entry) => !entry.isFile())
    : [];
  for (const { name } of tasks) {
    const sessions = join(crewmates, name, "sessions");
    attempt(sessions, () => {
      for (const path of plainPathsIn(sessions))
        attempt(path, () => {
          const packed = packedPathOf(path);
          if (isGone(packed)) return;
          if (!isGone(path)) {
            if (!isOwnPlain(path) || !lstatSync(packed).isFile())
              throw new Error("something else has the name of one of its two forms");
            const fuller = fullerOf(path, savedBytes(packed));
            if (!fuller) throw new Error("each of its two forms has words of its own");
            rmSync(fuller === "plain" ? packed : path);
            if (fuller === "plain") return;
          }
          if (!openable(path) || !isOwnPlain(path)) throw new Error("it was not written back");
          done.restored += 1;
        });
    });
  }
  return done;
}

function fullerOf(path: string, packed: Buffer) {
  const file = openSync(path, "r");
  try {
    const { size } = fstatSync(file);
    const start = Buffer.alloc(Math.min(size, packed.length));
    // As `fullerFormAhead` reads it: one read may answer with less than it was asked for.
    for (let at = 0; at < start.length; ) {
      const read = readSync(file, start, at, start.length - at, at);
      if (read === 0) throw new Error("it ended before its length as it was read");
      at += read;
    }
    return fullerForm(start, size, packed);
  } finally {
    closeSync(file);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { "user-data": { type: "string" } } });
  try {
    const { restored, failed } = unpackConversations(values["user-data"] ?? defaultUserDataDir());
    console.log(`${restored} conversation files written back`);
    for (const path of failed) console.error(`could not be written back: ${path}`);
    if (failed.length > 0) process.exitCode = 1;
  } catch (caught) {
    console.error(caught instanceof Error ? caught.message : caught);
    process.exitCode = 1;
  }
  console.log(
    process.exitCode
      ? "older versions of the app still cannot open this record"
      : "older versions of the app can open this record",
  );
}
