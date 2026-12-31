#!/usr/bin/env node
/**
 * Writes every compressed conversation back as the plain file it was
 * (docs/saved-data/compressed-conversations.md), so a version of the app that
 * reads only plain ones shows them all, and only then lets such a version open
 * the record again. Quit the app first, and leave room for the plain files.
 *
 *   node scripts/unpack-conversations.ts [--user-data <dir>]
 *
 * A file that cannot be read back, or is reached through a link, stays
 * compressed and is named, as is a task's folder that cannot be listed, and
 * the command then answers exit code 1 and still keeps older versions out. So
 * it does when it cannot list the data folder or its tasks.
 */

import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { openable, plainPathsIn, standingForm } from "../src/core/storage/packedSessions.ts";
import { markCompressed } from "../src/core/storage/savedDataCompatibility.ts";
import { defaultUserDataDir } from "./dispatch-corpus/userData.ts";

type Unpacked = { restored: number; failed: string[] };

export function unpackConversations(userData: string): Unpacked {
  const first = writeAllBack(userData);
  if (first.failed.length > 0) return first;
  markCompressed(userData, false);
  // Again, for one an app left open compressed before the mark went; with no mark it compresses none.
  let last: Unpacked | undefined;
  try {
    last = writeAllBack(userData);
  } finally {
    if (last?.failed.length !== 0) markCompressed(userData, true);
  }
  return { restored: first.restored + last.restored, failed: last.failed };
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
          if (standingForm(path) === path) return;
          if (openable(path)) done.restored += 1;
          else done.failed.push(path);
        });
    });
  }
  return done;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { "user-data": { type: "string" } } });
  const { restored, failed } = unpackConversations(
    values["user-data"] ?? defaultUserDataDir(),
  );
  console.log(`${restored} conversation files written back`);
  for (const path of failed) console.error(`could not be written back: ${path}`);
  if (failed.length > 0) {
    console.error("older versions of the app still cannot open this record");
    process.exitCode = 1;
  } else console.log("older versions of the app can open this record");
}
