import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchDir } from "../helpers/scratchDirs";

/**
 * A checkout of the fork whose main moved from release `from` to `to`, and
 * the bundle folder of the build installed at `from`, which
 * `INFINITARY_UPDATE_FORK_RESOURCES` stands in for a run from source. Its
 * `fork/go-live.sh` stands in for the real one, which needs a Mac's signing
 * identity: it makes an empty app, and as an installer only waits to be told
 * to give up.
 */
export function forkCheckout(from: string, to: string) {
  const root = scratchDir("infinitary-fork-checkout-");
  const repo = join(root, "repo");
  const installPath = join(root, "Infinitary.app");
  const resources = join(installPath, "Contents", "Resources");
  mkdirSync(join(repo, "fork"), { recursive: true });
  mkdirSync(resources, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  writeFileSync(
    join(repo, "fork", "go-live.sh"),
    `#!/usr/bin/env bash
if [ "$1" = --build-only ]; then
  while [ $# -gt 0 ]; do [ "$1" = --into ] && into=$2; shift; done
  mkdir -p "$into/Infinitary.app"
else
  : >"$2/handed-over"
  for _ in $(seq 600); do
    [ -f "$2/give-up" ] && exit 1
    sleep 0.1
  done
fi
`,
  );
  const commit = (tag: string) => {
    writeFileSync(join(repo, "version.txt"), tag);
    git("add", "-A");
    git("commit", "-q", "-m", tag);
    git("tag", tag);
    return git("rev-parse", "HEAD");
  };
  const installed = commit(`v${from}`);
  const next = commit(`v${to}`);
  writeFileSync(
    join(resources, "fork-build.json"),
    JSON.stringify({ commit: installed, repo, installPath }),
  );
  return { resources, installed, next };
}
