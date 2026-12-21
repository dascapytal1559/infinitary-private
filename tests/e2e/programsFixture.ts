import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ProgramsReading, programsReadingSchema } from "../../src/shared/programs";

/**
 * A programs list installed in a test home, for Settings → Programs: a command
 * that prints a reading the real list made, taken three hours ago.
 * @journey-area src/core/programs/
 */

/** The reading as the installed list printed it, in the shape the product checks. */
export const READING: ProgramsReading = programsReadingSchema.parse(
  JSON.parse(readFileSync(join(import.meta.dirname, "../fixtures/programs-reading.json"), "utf8")),
);

const listIn = (homeDir: string) => join(homeDir, ".local/share/programs/programs");

function install(homeDir: string, script: string): void {
  mkdirSync(join(homeDir, ".local/share/programs"), { recursive: true });
  writeFileSync(listIn(homeDir), `#!/bin/sh\n${script}\n`);
  chmodSync(listIn(homeDir), 0o755);
}

/**
 * Installs the list, or has it print something else from now on, after the
 * seconds a list that asks other computers takes.
 */
export function installProgramsList(
  homeDir: string,
  change: Partial<ProgramsReading> = {},
  seconds = 0,
): void {
  const read_at = Date.now() / 1000 - 3 * 3600 - 60;
  install(homeDir, `sleep ${seconds}\nexec cat "$(dirname "$0")/reading.json"`);
  writeFileSync(
    join(homeDir, ".local/share/programs/reading.json"),
    JSON.stringify({ ...READING, read_at, ...change }),
  );
}

/** From here on the list stops with an error. */
export const failProgramsList = (homeDir: string) => install(homeDir, "exit 1");
