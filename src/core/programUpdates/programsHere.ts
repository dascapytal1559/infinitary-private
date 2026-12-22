import { execFile } from "node:child_process";
import type { ProgramFact, ProgramId } from "@shared/programUpdates";
import { CODEX_SAVED_RESET_FLOOR } from "@shared/savedResets";
import { resolveAgyExecutable } from "../antigravity/agyExecutable";
import { AGY_OLDEST_SERVED } from "../antigravity/antigravityWords";
import { checkClaudeClient, claudeClientFloor, SHELL_LOOKUP_RETRY_MS } from "../claude/claudeCli";
import { checkCodexCli, parseCodexVersion } from "../codex/codexCli";
import { hostEnv, loginPathCapture } from "../hostEnv";
import { hostPlatform } from "../platform";
import { isExecutable, lookupThroughLoginShell } from "../userBin";

/** A `--version` that does not answer in this long reads as no version. */
const VERSION_TIMEOUT_MS = 10_000;

/** One installed program before its newest release is added. */
export type InstalledProgram = Omit<ProgramFact, "newest">;

/** The first x.y.z a program's `--version` or release names, read as Codex's own `--version` is. */
export const versionIn: (text: string) => string | undefined = parseCodexVersion;

export type ShellLookupGuards = {
  lookup?: (name: string, env: NodeJS.ProcessEnv) => Promise<string | undefined>;
  now?: () => number;
  platform?: () => string;
  /** Whether this run's settings file named the folders (`loginPathCapture`). */
  settingsNamed?: () => boolean;
};

/**
 * The login shell's `command -v name` for a read that repeats, such as the
 * programs' facts every few minutes on every computer, guarded as
 * `primeClaudeExecutable` guards Claude's: a hit is kept while it stays
 * executable, a miss is not asked again for `SHELL_LOOKUP_RETRY_MS`, and
 * Windows or a run whose settings named the folders asks no shell, since
 * nobody may be logged in there to answer it.
 */
export function guardedShellLookup(
  name: string,
  guards: ShellLookupGuards = {},
): (env: NodeJS.ProcessEnv) => Promise<string | undefined> {
  const lookup = guards.lookup ?? lookupThroughLoginShell;
  const now = guards.now ?? Date.now;
  const platform = guards.platform ?? hostPlatform;
  const settingsNamed = guards.settingsNamed ?? (() => loginPathCapture()?.source === "settings");
  let found: string | undefined;
  let missedAt: number | undefined;
  return async (env) => {
    if (platform() === "win32" || settingsNamed()) return undefined;
    if (found !== undefined && isExecutable(found)) return found;
    found = undefined;
    if (missedAt !== undefined && now() - missedAt < SHELL_LOOKUP_RETRY_MS) return undefined;
    found = await lookup(name, env);
    missedAt = found === undefined ? now() : undefined;
    return found;
  };
}

const codexThroughShell = guardedShellLookup("codex");

/** agy updates itself at the start of a run unless told not to, so a read never updates it. */
export function agyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...env, AGY_CLI_DISABLE_AUTO_UPDATE: "true" };
}

function readVersion(path: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      path,
      ["--version"],
      { timeout: VERSION_TIMEOUT_MS, env, windowsHide: true },
      (error, stdout) => resolve(error ? undefined : versionIn(String(stdout))),
    );
  });
}

/**
 * The copy of `program` the crew runs on this computer, found the way its
 * own sessions find it (`checkClaudeClient`, `resolveAgyExecutable`,
 * `checkCodexCli`), with its version and the oldest one Infinitary drives.
 */
export async function installedProgram(
  program: ProgramId,
  env: NodeJS.ProcessEnv = hostEnv(),
): Promise<InstalledProgram | undefined> {
  if (program === "claude-code") {
    const check = await checkClaudeClient(env);
    if (check.state === "missing") return undefined;
    const floor = check.state === "outdated" ? check.floor : claudeClientFloor();
    return {
      program,
      path: check.executable,
      ...(check.version ? { version: check.version } : {}),
      ...(floor ? { minimum: floor } : {}),
    };
  }
  if (program === "antigravity-cli") {
    const path = resolveAgyExecutable(env);
    if (!path) return undefined;
    const version = await readVersion(path, agyEnv(env));
    return {
      program,
      path,
      ...(version ? { version } : {}),
      minimum: AGY_OLDEST_SERVED.join("."),
    };
  }
  const check = await checkCodexCli({ env, lookup: codexThroughShell });
  if (check.state === "missing") return undefined;
  const version = versionIn(check.version);
  return {
    program,
    path: check.executable,
    ...(version ? { version } : {}),
    minimum: CODEX_SAVED_RESET_FLOOR,
  };
}
