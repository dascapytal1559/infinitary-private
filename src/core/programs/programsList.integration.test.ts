import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { invokeContract } from "@shared/ipc";
import { expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { programsListAt } from "./programsList";

/**
 * The captain's approved plan for one index of every program: Settings shows
 * the installed list's own reading, keeps the last one when a read fails, and
 * leaves the section out where no list is installed (docs/programs-list.md).
 *
 * The reading is one the installed list printed on 21 December 2026, cut to 16
 * of its 89 programs, with names and folders changed, two programs given
 * problems and one computer left out of reach, in the list's own words for each.
 */
const READING = join(import.meta.dirname, "../../../tests/fixtures/programs-reading.json");

/** A real program at a path with a space and a quote, which prints the reading only when asked for JSON. */
function installed() {
  const path = join(scratchDir("programs-list-"), "it's a home", "programs");
  mkdirSync(dirname(path));
  copyFileSync(READING, join(dirname(path), "reading.json"));
  const print = (script: string) => {
    writeFileSync(path, `#!/bin/sh\n${script}\n`);
    chmodSync(path, 0o755);
  };
  print('[ "$1" = --json ] && cat "$(dirname "$0")/reading.json"');
  return { path, print };
}

const answered = (view: unknown) => invokeContract["inf:programs:list"].response.parse(view);

it("answers what the installed list printed, and holds it for the next ask", async () => {
  const { path } = installed();
  const list = programsListAt(() => path);
  expect(list.held()).toEqual({ installed: true, reading: null, failedAt: null });
  const view = answered(await list.read());
  expect(view.failedAt).toBeNull();
  expect(view.reading?.count).toBe(16);
  expect(view.reading?.to_look_at).toBe(3);
  expect(view.reading?.programs.map((program) => program.name)).toContain("Nightly NAS backup");
  expect(answered(list.held())).toEqual(view);
});

it.each([
  ["stops with an error", "exit 1"],
  ["prints words that are not a reading", "echo 'Traceback (most recent call last):'"],
  ["prints a shape this app does not know", `echo '{"schema": 2, "programs": []}'`],
  ["never answers", "sleep 30"],
])("keeps the last reading when the list %s, then takes the next good one", async (_, script) => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { path, print } = installed();
  const good = readFileSync(path, "utf8").replace("#!/bin/sh\n", "");
  const list = programsListAt(() => path, { timeLimitMs: 2_000, outputLimit: 1024 * 1024 });
  const first = await list.read();
  const asked = Date.now();

  print(script);
  const failed = await list.read();
  expect(failed.reading).toEqual(first.reading);
  expect(failed.reading?.count).toBe(16);
  expect(failed.failedAt).toBeGreaterThanOrEqual(asked);

  print(good);
  expect((await list.read()).failedAt).toBeNull();
});

it("says no list is installed, and runs nothing, where there is none to run", async () => {
  const { path, print } = installed();
  const none = programsListAt(() => `${path}-not-there`);
  expect(answered(await none.read())).toEqual({ installed: false, reading: null, failedAt: null });

  print('touch "$(dirname "$0")/ran"');
  chmodSync(path, 0o644);
  expect((await programsListAt(() => path).read()).installed).toBe(false);
  expect(existsSync(join(dirname(path), "ran"))).toBe(false);
});
