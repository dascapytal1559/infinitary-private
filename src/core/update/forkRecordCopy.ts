import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { kindAt } from "../files/noFollow";
import {
  formatChangeDue,
  keepRecordBeforeSourceRun,
  SOURCE_RUN_COPY_DIR,
} from "../storage/sourceRunCopy";
import type { ForkBuild } from "./forkUpdates";

/** In the record copy: the build it was kept before. */
const KEPT_FOR_FILE = "fork-commit";

/**
 * Before a build of the fork first opens a record it would migrate, it keeps
 * upstream's copy of the record (`keepRecordBeforeSourceRun`), which is what
 * `go-live.sh` restores when the build does not start. A second start of the
 * same build keeps that first copy: the record may be part migrated by then.
 */
export function keepRecordBeforeForkBuild(
  dataDir: string,
  build: ForkBuild,
  copy?: (from: string, to: string) => void,
): string | null {
  if (!formatChangeDue(dataDir)) return null;
  const mark = join(dataDir, SOURCE_RUN_COPY_DIR, KEPT_FOR_FILE);
  if (existsSync(mark) && readFileSync(mark, "utf8") === build.commit) return null;
  const kept = keepRecordBeforeSourceRun(dataDir, copy);
  if (kept) writeFileSync(join(kept, KEPT_FOR_FILE), build.commit);
  return kept;
}

/**
 * The record copies kept to go back to: the one in the data folder, and those
 * `go-live.sh` moved beside it with the app each belongs to. Going back copies
 * one's files over the record's, its format marker among them.
 */
export async function keptRecords(dataDir: string): Promise<string[]> {
  const beside = dirname(dataDir);
  const goLives = (await readdir(beside))
    .filter((name) => name.startsWith(`${basename(dataDir)}.before-go-live-`))
    .map((name) => join(beside, name, "record"));
  const kept: string[] = [];
  for (const dir of [join(dataDir, SOURCE_RUN_COPY_DIR), ...goLives])
    if ((await kindAt(dir)) === "folder") kept.push(dir);
  return kept;
}
