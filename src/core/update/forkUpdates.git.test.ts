import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openDatabase } from "../storage/db";
import { recordPersistedFormat } from "../storage/savedDataCompatibility";
import { SOURCE_RUN_COPY_DIR } from "../storage/sourceRunCopy";
import { git } from "../workspace/git";
import {
  createForkUpdateChecker,
  type ForkUpdateChecker,
  keepRecordBeforeForkBuild,
  readForkBuild,
} from "./forkUpdates";
import { createUpdateSaving } from "./updateWork";

// The captain's ask for the fork: build main when it moves past the installed
// build, and install it only on their Update and restart (the five-step fix of
// the slow self-update they approved, which dropped install-when-quiet).

/**
 * Stands in for `fork/go-live.sh`, which needs a Mac and a signing identity:
 * `--build-only` leaves an app folder or fails as the commit's script says;
 * `--self-update` records what it was handed and waits to be told to give up.
 */
const script = (build: "ok" | "fails") => `#!/usr/bin/env bash
if [ "$1" = --build-only ]; then
  while [ $# -gt 0 ]; do [ "$1" = --into ] && into=$2; shift; done
  echo "$into" >>"$into/../builds-made"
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
const installers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const end of installers.splice(0)) await end();
  for (const checker of open.splice(0)) checker.dispose();
});

async function commit(repo: string, build: "ok" | "fails", words: string): Promise<string> {
  mkdirSync(join(repo, "fork"), { recursive: true });
  writeFileSync(join(repo, "fork", "go-live.sh"), script(build));
  chmodSync(join(repo, "fork", "go-live.sh"), 0o755);
  writeFileSync(join(repo, "change.txt"), words);
  await git(repo, ["add", "-A"]);
  await git(repo, ["commit", "-q", "-m", words]);
  return (await git(repo, ["rev-parse", "HEAD"])).trim();
}

async function fork() {
  const root = scratchDir("fork-updates-");
  const repo = join(root, "repo");
  mkdirSync(repo);
  await git(repo, ["init", "-q", "-b", "main"]);
  await git(repo, ["config", "user.name", "Test"]);
  await git(repo, ["config", "user.email", "test@example.com"]);
  const installed = await commit(repo, "ok", "installed");
  const dataDir = join(root, "data");
  const builds = `${dataDir}.fork-builds`;
  const installPath = join(root, "Infinitary.app");
  const work = {
    save: vi.fn(async () => "saved" as const),
    release: vi.fn(),
    resuming: () => [],
  };
  const notify = vi.fn();
  const start = () => {
    const checker = createForkUpdateChecker({
      build: { commit: installed, repo, installPath },
      currentVersion: "0.8.17",
      dataDir,
      channel: () => "stable",
      saving: createUpdateSaving(work),
      runsCrew: true,
      notify,
      // The test drives each read with `tick`.
      everyMs: 60 * 60 * 1000,
    });
    open.push(checker);
    return checker;
  };
  const handedOver = (sha: string) => existsSync(join(builds, sha, "handed-over"));
  // Ends a stand-in installer still waiting, so no test leaves one running.
  installers.push(async () => {
    if (work.save.mock.calls.length === 0) return;
    for (const made of readdirSync(builds, { withFileTypes: true }))
      if (made.isDirectory()) writeFileSync(join(builds, made.name, "give-up"), "");
    await vi.waitFor(() => expect(work.release).toHaveBeenCalled(), { timeout: 5_000 });
  });
  const buildsMade = () =>
    readFileSync(join(builds, "builds-made"), "utf8").trim().split("\n").length;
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

const short = (sha: string) => sha.slice(0, 7);

describe("the fork's updater", { timeout: 30_000 }, () => {
  it("builds main once it moves past the installed commit, and offers it", async () => {
    const f = await fork();
    const checker = f.start();
    await checker.tick();
    expect((await checker.getStatus()).notice).toBe(m.updateSourceUpToDate({ branch: "main" }));

    const next = await commit(f.repo, "ok", "next");
    await checker.tick();

    expect(existsSync(join(f.builds, next, "Infinitary.app"))).toBe(true);
    expect(await checker.getStatus()).toMatchObject({
      updateAvailable: true,
      latestVersion: short(next),
      source: { branch: "main", behind: 1 },
      install: { restarts: true, asksPassword: false },
    });
    expect(f.notify.mock.calls).toEqual([[m.updateForkReady({ commit: short(next) })]]);
  });

  it("installs nothing by itself, however many reads find a build ready", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");

    for (let read = 0; read < 4; read++) await checker.tick();

    expect((await checker.getStatus()).updateAvailable).toBe(true);
    expect(f.work.save).not.toHaveBeenCalled();
    expect(f.handedOver(next)).toBe(false);
  });

  it("installs at once on Update and restart, saving the running work first", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");
    await checker.tick();

    expect(await checker.install()).toEqual({ ok: true });

    expect(f.work.save).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(readFileSync(join(f.builds, next, "handed-over"), "utf8")).toBe(
        `${f.installPath}\n${f.dataDir}\n`,
      ),
    );
    expect((await checker.getStatus()).phase).toBe("installing");
  });

  // Step 4 of that fix: the copy opened during an install ran from the old
  // bundle in the builds folder, and rebuilding the commit deleted it.
  it("builds and installs nothing while a go-live script is installing", async () => {
    const f = await fork();
    const next = await commit(f.repo, "ok", "next");
    const oldBundle = join(f.builds, next, "previous.app");
    mkdirSync(oldBundle, { recursive: true });
    // This process stands in for the script, which names itself while it runs.
    writeFileSync(join(f.builds, "installing"), `${process.pid}\n`);
    const checker = f.start();

    await checker.tick();
    await checker.checkNow();

    expect(existsSync(oldBundle)).toBe(true);
    expect(await checker.install()).toEqual({
      ok: false,
      problem: m.updateSourceAlreadyUpdating(),
    });

    rmSync(join(f.builds, "installing"));
    await checker.tick();

    expect(existsSync(join(f.builds, next, "Infinitary.app"))).toBe(true);
  });

  it("lets the work carry on when the installer gives up with the app still running", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");
    await checker.tick();
    await checker.install();

    writeFileSync(join(f.builds, next, "give-up"), "");

    await vi.waitFor(() => expect(f.work.release).toHaveBeenCalledTimes(1), { timeout: 5_000 });
    expect(await checker.getStatus()).toMatchObject({
      problem: m.updateForkNotInstalled({ commit: short(next) }),
      updateAvailable: false,
    });
  });

  it("tries a failed build again only when asked to check", async () => {
    const f = await fork();
    const checker = f.start();
    const broken = await commit(f.repo, "fails", "broken");

    await checker.tick();
    await checker.tick();

    expect(f.buildsMade()).toBe(1);
    expect(await checker.getStatus()).toMatchObject({
      updateAvailable: false,
      problem: m.updateForkBuildFailed({
        commit: short(broken),
        log: join(f.builds, broken, "build.log"),
      }),
    });

    await checker.checkNow();

    // Its failure is said again once the second build has ended.
    await vi.waitFor(async () => expect((await checker.getStatus()).problem).toBeDefined(), {
      timeout: 5_000,
    });
    expect(f.buildsMade()).toBe(2);
  });

  it("says a build was rolled back and does not offer it again", async () => {
    const f = await fork();
    const next = await commit(f.repo, "ok", "next");
    mkdirSync(join(f.builds, next, "Infinitary.app"), { recursive: true });
    writeFileSync(join(f.builds, next, "built"), "");
    writeFileSync(join(f.builds, "last.json"), `{"commit":"${next}","outcome":"rolled-back"}\n`);

    const checker = f.start();
    await checker.tick();

    expect(await checker.getStatus()).toMatchObject({
      updateAvailable: false,
      problem: m.updateForkRolledBack({ commit: short(next) }),
    });
    expect(f.work.save).not.toHaveBeenCalled();
  });

  it("does not install a build that main no longer has", async () => {
    const f = await fork();
    const checker = f.start();
    await commit(f.repo, "ok", "next");
    await checker.tick();

    await git(f.repo, ["reset", "-q", "--hard", f.installed]);

    expect(await checker.install()).toEqual({
      ok: false,
      problem: m.updateSourceNothingToTake(),
    });
    expect(f.work.save).not.toHaveBeenCalled();
    expect((await checker.getStatus()).notice).toBe(m.updateSourceUpToDate({ branch: "main" }));
  });

  it("is read only by the copy installed where it was built to go", async () => {
    const root = scratchDir("fork-build-");
    const resources = join(root, "Infinitary.app", "Contents", "Resources");
    mkdirSync(resources, { recursive: true });
    const build = {
      commit: "a".repeat(40),
      repo: "/repo",
      installPath: join(root, "Infinitary.app"),
    };
    writeFileSync(join(resources, "fork-build.json"), JSON.stringify(build));
    expect(readForkBuild(resources)).toEqual(build);

    writeFileSync(
      join(resources, "fork-build.json"),
      JSON.stringify({ ...build, installPath: "/Applications/Infinitary.app" }),
    );
    expect(readForkBuild(resources)).toBeNull();
  });
});

// Step 1 of that fix: the way back holds the record alone, and only a build
// that changes how the record is saved takes it.
describe("the record a build of the fork keeps before it opens it", () => {
  const build = {
    commit: "a".repeat(40),
    repo: "/repo",
    installPath: "/Applications/Infinitary.app",
  };

  it("keeps none when the build changes nothing in how the record is saved", () => {
    const dir = scratchDir("fork-record-");
    openDatabase(dir).close();
    recordPersistedFormat(dir);

    keepRecordBeforeForkBuild(dir, build, copyFileSync);
    // Knowledge not opened yet and a current database: nothing is due.
    expect(existsSync(join(dir, SOURCE_RUN_COPY_DIR))).toBe(false);
  });

  it("keeps the first copy when the same build starts again before it finished migrating", () => {
    const dir = scratchDir("fork-record-");
    // A record with no format marker is one this build would change.
    openDatabase(dir).close();
    rmSync(join(dir, "saved-data-format.json"), { force: true });
    writeFileSync(join(dir, "firstmate.db-wal"), "before the build");

    const kept = keepRecordBeforeForkBuild(dir, build, copyFileSync) as string;
    writeFileSync(join(dir, "firstmate.db-wal"), "part migrated");

    expect(keepRecordBeforeForkBuild(dir, build, copyFileSync)).toBeNull();
    expect(readFileSync(join(kept, "firstmate.db-wal"), "utf8")).toBe("before the build");
  });
});
