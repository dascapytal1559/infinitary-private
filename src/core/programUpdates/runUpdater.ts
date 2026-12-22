import { execFile } from "node:child_process";
import {
  type ProgramId,
  type ProgramRunAnswer,
  UPDATER_OUTPUT_CHARS,
} from "@shared/programUpdates";
import { oneAgyRunAtATime } from "../antigravity/agyRuns";
import { hostEnv } from "../hostEnv";
import { hostPlatform } from "../platform";
import { type InstalledProgram, installedProgram } from "./programsHere";

/** An updater still running after this long has failed. */
const UPDATER_TIMEOUT_MS = 10 * 60 * 1000;
const TASKLIST_TIMEOUT_MS = 10_000;

export type RunResult = { code: number | null; output: string };

export type UpdaterDeps = {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  installed?: (program: ProgramId, env: NodeJS.ProcessEnv) => Promise<InstalledProgram | undefined>;
  run?: (path: string, args: string[], env: NodeJS.ProcessEnv) => Promise<RunResult>;
  /** Windows' process list as `tasklist /FO CSV /NH` prints it. */
  tasklist?: (image: string) => Promise<string>;
};

/** The name Windows lists a running copy of `program` under, whatever shim started it. */
export const WINDOWS_IMAGES: Record<ProgramId, string> = {
  "claude-code": "claude.exe",
  "antigravity-cli": "agy.exe",
  "codex-cli": "codex.exe",
};

/** Whether `tasklist /FI "IMAGENAME eq <image>" /FO CSV /NH` lists a running copy. */
export function listsImage(tasklistOutput: string, image: string): boolean {
  const wanted = `"${image.toLowerCase()}"`;
  return tasklistOutput.split(/\r?\n/).some((line) => line.trim().toLowerCase().startsWith(wanted));
}

function runFile(path: string, args: string[], env: NodeJS.ProcessEnv): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(
      path,
      args,
      { timeout: UPDATER_TIMEOUT_MS, env, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
        resolve({ code, output: `${String(stdout)}${String(stderr)}` });
      },
    );
  });
}

function tasklist(image: string): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      "tasklist",
      // i18n-exempt: tasklist's own filter syntax, never shown
      ["/FI", `IMAGENAME eq ${image}`, "/FO", "CSV", "/NH"],
      { timeout: TASKLIST_TIMEOUT_MS, env: hostEnv(), windowsHide: true },
      // A list that cannot be read is taken as empty: the updater then says itself whether the file was free.
      (error, stdout) => resolve(error ? "" : String(stdout)),
    );
  });
}

function tail(output: string): string | undefined {
  const trimmed = output.trim();
  if (!trimmed) return undefined;
  return trimmed.length > UPDATER_OUTPUT_CHARS
    ? trimmed.slice(trimmed.length - UPDATER_OUTPUT_CHARS)
    : trimmed;
}

/**
 * Runs the updater of the copy at `path` (`<path> update`), only when that
 * is still the copy of `program` the crew runs here, and answers the
 * version read afterwards. On Windows it refuses `in-use` while a copy of
 * the program runs, since Windows keeps a running program's file; the
 * home asks again until its sessions end.
 */
export async function runProgramUpdate(
  program: ProgramId,
  path: string,
  deps: UpdaterDeps = {},
): Promise<ProgramRunAnswer> {
  const env = deps.env ?? hostEnv();
  const installed = deps.installed ?? installedProgram;
  const before = await installed(program, env);
  if (!before || before.path !== path) return { ok: false, refused: "moved" };
  if ((deps.platform ?? hostPlatform()) === "win32") {
    const listed = await (deps.tasklist ?? tasklist)(WINDOWS_IMAGES[program]);
    if (listsImage(listed, WINDOWS_IMAGES[program])) return { ok: false, refused: "in-use" };
  }
  const run = () => (deps.run ?? runFile)(path, ["update"], env);
  // agy saves a renewed sign-in to the keychain, which two of its runs at once break (`agyRuns.ts`).
  const result = program === "antigravity-cli" ? await oneAgyRunAtATime(run) : await run();
  if (result.code !== 0) {
    const output = tail(result.output);
    return { ok: false, refused: "failed", ...(output ? { output } : {}) };
  }
  const after = await installed(program, env);
  return { ok: true, ...(after?.version ? { version: after.version } : {}) };
}

/** One update of each copy at a time on this computer: a second ask joins the first. */
export class ProgramUpdater {
  private readonly running = new Map<string, Promise<ProgramRunAnswer>>();

  constructor(private readonly deps: UpdaterDeps = {}) {}

  run(program: ProgramId, path: string): Promise<ProgramRunAnswer> {
    const key = `${program}\n${path}`;
    const joined = this.running.get(key);
    if (joined) return joined;
    const started = runProgramUpdate(program, path, this.deps).finally(() => {
      this.running.delete(key);
    });
    this.running.set(key, started);
    return started;
  }
}
