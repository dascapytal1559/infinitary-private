import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostEnv } from "../../src/core/hostEnv";
import { scratchDir } from "./scratchDirs";

export type SudoPolicy =
  | "asks"
  | "nopasswd"
  | "nopasswd-watched"
  | "not-admin"
  | "not-admin-sudo-rs";

/**
 * A stand-in sudo saying sudo 1.9's own messages (`not-admin-sudo-rs` says
 * sudo-rs 0.2.13's refusal, which asks nothing): it asks once for
 * `password`, runs what follows `--` as this user, and keeps every argument it
 * was started with and whether its environment held the password, never the
 * environment itself. `nopasswd-watched` asks for nothing and keeps whether
 * anything reached its input all the same, staying the command's parent to see it,
 * so a signal meets it first. It holds the password only as a checksum and in base64,
 * so a search for the password finds no file of its own.
 */
export function standInSudo(policy: SudoPolicy, password: string) {
  const root = scratchDir("infinitary-sudo-");
  const program = join(root, "sudo");
  const sum = execFileSync("cksum", { input: password, env: hostEnv() }).toString().trim();
  writeFileSync(
    program,
    `#!/bin/sh
printf '%s\\n' "$@" >> '${root}/argv'
if env | grep -qF -- "$(printf '%s' '${Buffer.from(password).toString("base64")}' | base64 -d)"; then : > '${root}/env-held'; fi
prompt=$(printf '%s' "$4" | sed 's/%%/%/g')
while [ "$1" != "--" ]; do shift; done
shift
if [ '${policy}' = nopasswd ]; then exec "$@"; fi
if [ '${policy}' = nopasswd-watched ]; then
  "$@"
  status=$?
  # Whatever was written on sudo's input is still there, the command's own being empty.
  if [ "$(head -c 1 | wc -c)" -gt 0 ]; then : > '${root}/input'; fi
  exit $status
fi
if [ '${policy}' = not-admin-sudo-rs ]; then echo "sudo: I'm sorry casey. I'm afraid I can't do that" >&2; exit 1; fi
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
  return {
    program,
    root,
    argv: () => read("argv"),
    environmentHeld: () => existsSync(join(root, "env-held")),
    inputReceived: () => existsSync(join(root, "input")),
  };
}
