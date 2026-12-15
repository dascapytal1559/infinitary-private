import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostEnv } from "../../src/core/hostEnv";
import { scratchDir } from "./scratchDirs";

export type SudoPolicy = "asks" | "nopasswd" | "not-admin";

/**
 * A stand-in sudo saying sudo 1.9's own messages: it asks once for
 * `password`, runs what follows `--` as this user, and keeps every argument
 * and environment variable it was started with. It holds only the
 * password's checksum, so a search for the password finds no file of its own.
 */
export function standInSudo(policy: SudoPolicy, password: string) {
  const root = scratchDir("infinitary-sudo-");
  const program = join(root, "sudo");
  const sum = execFileSync("cksum", { input: password, env: hostEnv() }).toString().trim();
  writeFileSync(
    program,
    `#!/bin/sh
printf '%s\\n' "$@" >> '${root}/argv'
env >> '${root}/env'
prompt=$(printf '%s' "$4" | sed 's/%%/%/g')
while [ "$1" != "--" ]; do shift; done
shift
if [ '${policy}' = nopasswd ]; then exec "$@"; fi
printf '%s' "$prompt" >&2
IFS= read -r typed
if [ '${policy}' = not-admin ]; then echo 'casey is not in the sudoers file.' >&2; exit 1; fi
if [ "$(printf '%s' "$typed" | cksum)" = '${sum}' ]; then exec "$@"; fi
echo 'Sorry, try again.' >&2
printf '%s' "$prompt" >&2
IFS= read -r typed || { echo 'sudo: no password was provided' >&2; exit 1; }
exit 1
`,
    { mode: 0o700 },
  );
  const read = (name: string) =>
    existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8") : "";
  return { program, root, argv: () => read("argv"), env: () => read("env") };
}
