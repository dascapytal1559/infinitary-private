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
 * that cannot be listed, and the command then answers exit code 1 and still
 * keeps older versions out. So it does when it cannot list the data folder or
 * its tasks.
 */

import { accessSync, constants, readdirSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromiumHolder, lockFolder, windowsLockHeld } from "../src/core/helper/lock.ts";
import { acquireMoveLock, moveLockPathFor, releaseMoveLock } from "../src/core/storage/moveLock.ts";
import {
  isGone,
  isOwnPlain,
  openable,
  packedPathOf,
  plainPathsIn,
} from "../src/core/storage/packedSessions.ts";
import { markCompressed } from "../src/core/storage/savedDataCompatibility.ts";
import { defaultUserDataDir } from "./dispatch-corpus/userData.ts";

type Unpacked = { restored: number; failed: string[] };

export function unpackConversations(userData: string): Unpacked {
  const record = resolve(userData);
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

/** A standby copy's place in the work folder that keeps it (`STANDBY_DIR` and `STANDBY_COPY`, src/core/standby/keeper.ts). */
const STANDBY_COPY = /[\\/]standby[\\/]copy$/;

/**
 * Keeps every version of the app from opening the record, and its background
 * work from changing it, until the answer is called. The app looks for the
 * move's lock before and after it takes its own, so with that lock held first
 * no app is missed between the two looks here.
 */
function keepAppsOut(record: string): () => void {
  const work = STANDBY_COPY.test(record) ? resolve(record, "../..") : join(record, "work");
  const app = dirname(work);
  const move = moveLockPathFor(app);
  if (!acquireMoveLock(move)) throw new Error("this folder is being moved or restored already");
  try {
    if (
      process.platform === "win32"
        ? windowsLockHeld(join(app, "lockfile"))
        : chromiumHolder(app, hostname()) !== null
    )
      throw new Error("the app is open: quit it first");
    const release = lockFolder(work);
    return () => {
      release();
      releaseMoveLock(move);
    };
  } catch (caught) {
    releaseMoveLock(move);
    throw caught;
  }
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
          if (isGone(packedPathOf(path))) return;
          // A plain file beside a compressed one is the newer of the two, and stays.
          const restores = isGone(path) && openable(path);
          if (!isOwnPlain(path)) throw new Error("no plain file of the task's own stands there");
          accessSync(path, constants.R_OK);
          if (restores) done.restored += 1;
        });
    });
  }
  return done;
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
