// The app's git on a crewmate's search path (git integration phase 2,
// docs/forge.md "The app's own git"): scripts/git-launcher.c, compiled.
//
// On a Mac, `pnpm install` (through scripts/ensure-bundled-git.ts) builds it
// once for both chips into one file, gitignored vendor/git-bin/git, which
// electron-builder.yml ships as Contents/Resources/git-bin/ and an
// unpackaged checkout runs in place (src/core/workspace/bundledGit.ts).
// A file that already holds both chips is one @electron/universal takes as
// it is, so it needs no line in mac.x64ArchFiles.
//
// Only a Mac that builds Infinitary compiles it, with Apple's developer
// tools; a person who installs the app gets it built. A Mac with no
// developer tools skips it with a note, and that checkout then runs the
// system git (resolveBundledGit finds no launcher).
//
// Beside it go the stand-ins for a few Mac commands (scripts/command-guard.c,
// docs/agents-reach.md "Mac commands a crewmate's shell refuses").
//
// A folder whose stamp names the sources' hash is left alone, so a repeat
// install does no work.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const GIT_LAUNCHER_SOURCE = join(root, "scripts", "git-launcher.c");
const COMMAND_GUARD_SOURCE = join(root, "scripts", "command-guard.c");
/** The Mac commands a crewmate's shell runs through a stand-in, by full path. */
const GUARDED_COMMANDS = ["/bin/launchctl", "/usr/bin/sfltool", "/usr/bin/pkill", "/usr/bin/killall"];
/** The oldest macOS the app runs on, read from electron-builder.yml's `mac.minimumSystemVersion`. */
function oldestMacOS(): string {
  const found = /^\s+minimumSystemVersion:\s*"([\d.]+)"/m.exec(
    readFileSync(join(root, "electron-builder.yml"), "utf8"),
  );
  if (!found?.[1]) throw new Error("electron-builder.yml names no mac.minimumSystemVersion");
  return found[1];
}
const STAMP = ".infinitary-source";

/**
 * Compiles the launcher to `out`: for both Mac chips with Apple's clang when
 * `universal`, else for this machine with its own C compiler (`cc`), the way
 * a test builds it. Throws with the compiler's words when it fails.
 */
export function compileGitLauncher(out: string, { universal }: { universal: boolean }): void {
  compile(out, [GIT_LAUNCHER_SOURCE], universal);
}

/** Compiles the stand-in for the command at `real`, its full path; a test names a fake's. */
export function compileCommandGuard(
  out: string,
  real: string,
  { universal }: { universal: boolean },
): void {
  compile(out, [`-DREAL_PROGRAM=${JSON.stringify(real)}`, COMMAND_GUARD_SOURCE], universal);
}

function compile(out: string, input: readonly string[], universal: boolean): void {
  const [program, ...args] = universal
    ? [
        "/usr/bin/xcrun",
        "clang",
        "-arch",
        "arm64",
        "-arch",
        "x86_64",
        `-mmacosx-version-min=${oldestMacOS()}`,
      ]
    : ["cc"];
  const run = spawnSync(
    program as string,
    [...args, "-O2", "-Wall", "-Werror", "-o", out, ...input],
    { encoding: "utf8" },
  );
  if (run.status !== 0) {
    throw new Error(
      `could not compile ${basename(out)} for the app's git folder: ${run.error?.message ?? run.stderr.trim()}`,
    );
  }
}

/** Whether this Mac has Apple's developer tools; asks without starting their installer. */
function hasDeveloperTools(): boolean {
  return spawnSync("/usr/bin/xcode-select", ["-p"], { stdio: "ignore" }).status === 0;
}

function sourceStamp(): string {
  const hash = createHash("sha256").update(JSON.stringify(GUARDED_COMMANDS));
  for (const source of [GIT_LAUNCHER_SOURCE, COMMAND_GUARD_SOURCE]) hash.update(readFileSync(source));
  return hash.digest("hex");
}

/**
 * Builds `<binDir>/git` and the stand-ins beside it for both chips unless
 * the ones there were built from these sources. Returns whether a launcher is in place.
 */
export function ensureGitLauncher(binDir: string = join(root, "vendor", "git-bin")): boolean {
  const stamp = join(binDir, STAMP);
  const want = sourceStamp();
  if (
    existsSync(join(binDir, "git")) &&
    existsSync(stamp) &&
    readFileSync(stamp, "utf8").trim() === want
  ) {
    return true;
  }
  if (!hasDeveloperTools()) {
    console.warn(
      "[infinitary] this Mac has no developer tools, so the app's git launcher was not built; " +
        "this checkout runs the system git. Install them with `xcode-select --install` and re-run `pnpm install`.",
    );
    return false;
  }
  const partial = `${binDir}.${process.pid}.partial`;
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { recursive: true });
  try {
    compileGitLauncher(join(partial, "git"), { universal: true });
    for (const real of GUARDED_COMMANDS) {
      compileCommandGuard(join(partial, basename(real)), real, { universal: true });
    }
    writeFileSync(join(partial, STAMP), `${want}\n`);
    rmSync(binDir, { recursive: true, force: true });
    renameSync(partial, binDir);
  } finally {
    rmSync(partial, { recursive: true, force: true });
  }
  console.log(`[infinitary] the app's git launcher is in ${binDir}`);
  return true;
}
