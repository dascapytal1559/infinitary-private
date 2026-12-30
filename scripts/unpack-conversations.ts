#!/usr/bin/env node
/**
 * Writes every compressed conversation back as the plain file it was
 * (docs/saved-data/compressed-conversations.md), so a version of the app that
 * reads only plain ones shows them all. Quit the app first, and leave room for
 * the plain files.
 *
 *   node scripts/unpack-conversations.ts [--user-data <dir>]
 *
 * A file that cannot be read back, or is reached through a link, stays
 * compressed and is named, and the command then answers exit code 1.
 */

import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isPacked, openable, plainPathsIn, standingForm } from "../src/core/storage/packedSessions.ts";
import { defaultUserDataDir } from "./dispatch-corpus/userData.ts";

export function unpackConversations(userData: string): { restored: number; failed: string[] } {
  const crewmates = join(userData, "crewmates");
  const done = { restored: 0, failed: [] as string[] };
  const tasks = existsSync(crewmates) ? readdirSync(crewmates) : [];
  for (const path of tasks.flatMap((task) => plainPathsIn(join(crewmates, task, "sessions")))) {
    try {
      if (!isPacked(standingForm(path) ?? "")) continue;
      if (openable(path)) done.restored += 1;
      else done.failed.push(path);
    } catch {
      done.failed.push(path);
    }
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
  if (failed.length > 0) process.exitCode = 1;
}
