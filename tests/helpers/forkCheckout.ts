import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, expect, type Mock, vi } from "vitest";
import {
  createForkUpdateChecker,
  type ForkUpdateChecker,
  type ForkUpdateOptions,
} from "../../src/core/update/forkUpdates";
import {
  type CrewWorkForUpdate,
  createUpdateSaving,
  type WordsForUpdate,
} from "../../src/core/update/updateWork";
import { git } from "../../src/core/workspace/git";
import { processTable } from "./processTable";
import { scratchDir } from "./scratchDirs";

/** How a commit's go-live script builds, or a script of the test's own. */
type Build = "ok" | "fails" | { script: string };

/**
 * Stands in for `fork/go-live.sh`, which needs a Mac and a signing identity:
 * `--build-only` waits while a `hold-start` file is in the builds folder, says
 * it is installing packages, waits while a `hold` file is there, then leaves
 * an app folder or fails as the commit's script says; `--self-update` records
 * what it was handed and waits to be told to give up.
 */
const script = (build: Build) =>
  typeof build === "object"
    ? build.script
    : `#!/usr/bin/env bash
if [ "$1" = --build-only ]; then
  while [ $# -gt 0 ]; do [ "$1" = --into ] && into=$2; shift; done
  echo "$into" >>"$into/../builds-made"
  while [ -f "$into/../hold-start" ]; do sleep 0.05; done
  printf '{"step":"install","done":1,"of":4}\n' >"$FORK_BUILD_PROGRESS"
  while [ -f "$into/../hold" ]; do sleep 0.05; done
  ${build === "ok" ? 'mkdir -p "$into/Infinitary.app"' : "exit 1"}
else
  printf '%s\\n%s\\n' "$FORK_INSTALL_PATH" "$FORK_DATA_DIR" >"$2/handed-over"
  for _ in $(seq 100); do
    [ -f "$2/give-up" ] && exit 1
    sleep 0.1
  done
fi
`;

const open: ForkUpdateChecker[] = [];
const scripts: (() => Promise<void>)[] = [];

/** Ends each updater a test started and every script of its commits, after that test. */
export function forkUpdatersEachTest(): void {
  afterEach(async () => {
    for (const checker of open.splice(0)) checker.dispose();
    for (const end of scripts.splice(0)) await end();
  }, 40_000);
}

export async function commit(repo: string, build: Build, words: string): Promise<string> {
  mkdirSync(join(repo, "fork"), { recursive: true });
  writeFileSync(join(repo, "fork", "go-live.sh"), script(build));
  chmodSync(join(repo, "fork", "go-live.sh"), 0o755);
  writeFileSync(join(repo, "change.txt"), words);
  await git(repo, ["add", "-A"]);
  await git(repo, ["commit", "-q", "-m", words]);
  return (await git(repo, ["rev-parse", "HEAD"])).trim();
}

/**
 * A checkout with one commit, installed, and the real fork updater over it.
 * `parts` gives a test its own crew, its own work at risk or the words a window holds.
 */
export async function fork(
  {
    words,
    ...parts
  }: Pick<Partial<ForkUpdateOptions>, "restartWork" | "restartTiming" | "now"> & {
    words?: WordsForUpdate;
  } = {},
  build: Build = "ok",
) {
  const root = scratchDir("fork-updates-");
  const repo = join(root, "repo");
  mkdirSync(repo);
  await git(repo, ["init", "-q", "-b", "main"]);
  await git(repo, ["config", "user.name", "Test"]);
  await git(repo, ["config", "user.email", "test@example.com"]);
  const installed = await commit(repo, build, "installed");
  const dataDir = join(root, "data");
  const builds = `${dataDir}.fork-builds`;
  const installPath = join(root, "Infinitary.app");
  const work: Record<"save" | "release", Mock> & {
    saveUncut: Mock<NonNullable<CrewWorkForUpdate["saveUncut"]>>;
    resuming: () => string[];
  } = {
    save: vi.fn(async () => "saved" as const),
    saveUncut: vi.fn<NonNullable<CrewWorkForUpdate["saveUncut"]>>(async () => "saved"),
    release: vi.fn(),
    resuming: () => [],
  };
  const notify: Mock = vi.fn();
  const start = (everyMs = 60 * 60 * 1000, commit = installed) => {
    const checker = createForkUpdateChecker({
      build: { commit, repo, installPath },
      currentVersion: "0.8.17",
      dataDir,
      channel: () => "stable",
      saving: createUpdateSaving(work, Date.now, words),
      notify,
      everyMs,
      ...parts,
    });
    open.push(checker);
    return checker;
  };
  const handedOver = (sha: string) => existsSync(join(builds, sha, "handed-over"));
  // Each script runs by its path in the builds folder, so the process table says when it is gone;
  // a file it wrote last would say so while it still ends.
  scripts.push(() =>
    vi.waitFor(
      () => {
        for (const made of readdirSync(builds).filter(handedOver))
          writeFileSync(join(builds, made, "give-up"), "");
        expect(processTable().filter(({ command }) => command.includes(builds))).toEqual([]);
      },
      { timeout: 30_000, interval: 50 },
    ),
  );
  const buildsMade = () =>
    existsSync(join(builds, "builds-made"))
      ? readFileSync(join(builds, "builds-made"), "utf8").trim().split("\n").length
      : 0;
  return {
    repo,
    installed,
    dataDir,
    builds,
    installPath,
    work,
    notify,
    start,
    handedOver,
    buildsMade,
  };
}
