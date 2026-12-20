import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type ProgramsReading, type ProgramsView, programsReadingSchema } from "@shared/programs";
import { runBoundedCommand } from "../jobs/boundedCommand";

/**
 * The programs list the person installed on the first mate's computer, for
 * Settings → Programs (docs/programs-list.md): a command that asks each of
 * their computers what runs there and prints one JSON reading. This app only
 * reads it, and no list installed means the section is not offered.
 */
export type ProgramsList = {
  /** What is held now, without running anything. */
  held(): ProgramsView;
  /** Runs the list; asks made while one runs share its answer. */
  read(): Promise<ProgramsView>;
};

export const programsListPath = () => join(homedir(), ".local/share/programs/programs");

/**
 * A list of 90 programs on five computers took 7 seconds and printed 90 KB;
 * one waiting on a computer out of reach takes up to half a minute more.
 */
const LIMITS = { timeLimitMs: 60_000, outputLimit: 8 * 1024 * 1024 };

/** The reading in what the list printed, or null when it is not one this app knows. */
function readingIn(output: string): ProgramsReading | null {
  try {
    return programsReadingSchema.safeParse(JSON.parse(output)).data ?? null;
  } catch {
    return null;
  }
}

export function programsListAt(
  path: () => string = programsListPath,
  limits: { timeLimitMs: number; outputLimit: number } = LIMITS,
): ProgramsList {
  let reading: ProgramsReading | null = null;
  let failedAt: number | null = null;
  let running: Promise<ProgramsView> | null = null;

  const installed = () => {
    try {
      accessSync(path(), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  const held = (): ProgramsView =>
    installed()
      ? { installed: true, reading, failedAt }
      : { installed: false, reading: null, failedAt: null };
  const run = async () => {
    const ran = await runBoundedCommand(`'${path().replaceAll("'", "'\\''")}' --json`, limits);
    const next = ran.kind === "exited" && ran.code === 0 ? readingIn(ran.output) : null;
    if (next) reading = next;
    failedAt = next ? null : Date.now();
    if (!next) {
      // i18n-exempt: a log line, never shown to a person
      const how = ran.kind === "exited" ? `exit code ${ran.code}` : ran.kind;
      console.warn(`[programs] the list was not read: ${how}`);
    }
    return held();
  };
  return {
    held,
    read() {
      if (!installed()) return Promise.resolve(held());
      running ??= run().finally(() => {
        running = null;
      });
      return running;
    },
  };
}
