import { execFile } from "node:child_process";
import type { ProgramFact, ProgramId } from "@shared/programUpdates";
import { CODEX_SAVED_RESET_FLOOR } from "@shared/savedResets";
import { resolveAgyExecutable } from "../antigravity/agyExecutable";
import { AGY_OLDEST_SERVED } from "../antigravity/antigravityWords";
import { checkClaudeClient, claudeClientFloor } from "../claude/claudeCli";
import { checkCodexCli } from "../codex/codexCli";
import { hostEnv } from "../hostEnv";

/** A `--version` that does not answer in this long reads as no version. */
const VERSION_TIMEOUT_MS = 10_000;

/** One installed program before its newest release is added. */
export type InstalledProgram = Omit<ProgramFact, "newest">;

/** The first x.y.z a program's `--version` prints. */
export function versionIn(text: string): string | undefined {
  const match = text.match(/(\d+)\.(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : undefined;
}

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
  const check = await checkCodexCli({ env });
  if (check.state === "missing") return undefined;
  const version = versionIn(check.version);
  return {
    program,
    path: check.executable,
    ...(version ? { version } : {}),
    minimum: CODEX_SAVED_RESET_FLOOR,
  };
}
