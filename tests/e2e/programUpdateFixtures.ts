/**
 * INF-2394: fixture ownership follows the product reader. Stand-ins for the
 * programs whose updates the crew runs, read by `installedProgram`
 * (`programsHere.ts`): an `agy` where the program installs itself whose
 * `agy update` moves its version on as the real updater does, and a Codex
 * CLI at one version.
 * @journey-area src/core/programUpdates/
 */

import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Prepares a home with an `agy` in `~/.local/bin` (`resolveAgyExecutable`)
 * at `installed`, after `before` prepared it. Only shell built-ins, so it
 * needs no PATH. `kept.versionFile` names the file holding its version once
 * the home is prepared. With `failsWith`, `agy update` says those words on
 * stderr and exits 1, as an updater that cannot reach its server does.
 */
export function updatingAgyHome(
  kept: { versionFile: string },
  versions: { installed: string; newest: string },
  before: (home: string) => void = () => {},
  failsWith?: string,
): (home: string) => void {
  return (home) => {
    before(home);
    const bin = join(home, ".local", "bin");
    mkdirSync(bin, { recursive: true });
    kept.versionFile = join(bin, "agy-version");
    writeFileSync(kept.versionFile, versions.installed);
    const path = join(bin, "agy");
    writeFileSync(
      path,
      [
        "#!/bin/sh",
        `kept=${JSON.stringify(kept.versionFile)}`,
        'case "$1" in',
        '  --version) read -r v < "$kept"; echo "$v";;',
        failsWith === undefined
          ? `  update) echo "${versions.newest}" > "$kept"; echo "Updated to ${versions.newest}";;`
          : `  update) echo ${JSON.stringify(failsWith)} >&2; exit 1;;`,
        "  *) exit 1;;",
        "esac",
        "",
      ].join("\n"),
    );
    chmodSync(path, 0o755);
  };
}

/** A Codex CLI in `dir` that says it is `version` (`INFINITARY_CODEX_CLI`). */
export function codexAt(dir: string, version: string): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "codex");
  writeFileSync(path, `#!/bin/sh\necho "codex-cli ${version}"\n`);
  chmodSync(path, 0o755);
  return path;
}
