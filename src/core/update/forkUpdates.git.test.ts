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
import { UPDATE_PROBLEMS, UPDATE_WORDS } from "@shared/updateWords";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { updateStep } from "../../renderer/src/app/updateStep";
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

// The captain's ask for the fork: build main once it is past the installed
// build, and install it only on their Update and restart (the five-step fix of
// the slow self-update they approved, which dropped install-when-quiet).
// Their later ask, "Build only when I press Check for updates": nothing builds
// until that press, and the build shows its progress while it runs.

/**
 * Stands in for `fork/go-live.sh`, which needs a Mac and a signing identity:
 * `--build-only` says it is installing packages, waits while a `hold` file is
 * in the builds folder, then leaves an app folder or fails as the commit's
 * script says; `--self-update` records what it was handed and waits to be
 * told to give up.
 */
const script = (build: "ok" | "fails") => `#!/usr/bin/env bash
if [ "$1" = --build-only ]; then
  while [ $# -gt 0 ]; do [ "$1" = --into ] && into=$2; shift; done
  echo "$into" >>"$into/../builds-made"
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
  const start = (everyMs = 60 * 60 * 1000) => {
    const checker = createForkUpdateChecker({
      build: { commit: installed, repo, installPath },
      currentVersion: "0.8.17",
      dataDir,
      channel: () => "stable",
      saving: createUpdateSaving(work),
      runsCrew: true,
      notify,
      everyMs,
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

const short = (sha: string) => sha.slice(0, 7);

/** Check for updates, then the build it started, to its end. */
async function pressAndWait(checker: ForkUpdateChecker): Promise<void> {
  await checker.checkNow();
  await vi.waitFor(async () => expect((await checker.getStatus()).phase).not.toBe("checking"), {
    timeout: 5_000,
  });
}

describe("the fork's updater", { timeout: 30_000 }, () => {
  it("builds main only when Check for updates is pressed, and offers it", async () => {
    const f = await fork();
    // Reads of main come due every 20 ms, so a read that builds would build here.
    const checker = f.start(20);
    expect((await checker.getStatus()).notice).toBe(m.updateSourceUpToDate({ branch: "main" }));

    const next = await commit(f.repo, "ok", "next");
    for (let read = 0; read < 5; read++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect((await checker.getStatus()).notice).toBe(
        `${m.updateSourceAvailable({ branch: "main", count: 1, commit: short(next) })} ${m.updateForkPressToBuild()}`,
      );
    }
    expect(f.buildsMade()).toBe(0);
    expect(f.notify).not.toHaveBeenCalled();

    // The press answers at once that the build has begun.
    expect(await checker.checkNow()).toMatchObject({
      phase: "checking",
      notice: m.updateForkBuilding({ commit: short(next), branch: "main" }),
      percent: 0,
    });
    await vi.waitFor(async () => expect((await checker.getStatus()).updateAvailable).toBe(true), {
      timeout: 5_000,
    });

    expect(f.buildsMade()).toBe(1);
    expect(existsSync(join(f.builds, next, "Infinitary.app"))).toBe(true);
    expect(await checker.getStatus()).toMatchObject({
      updateAvailable: true,
      latestVersion: short(next),
      source: { branch: "main", behind: 1 },
      install: { restarts: true, asksPassword: false },
    });
    expect(f.notify.mock.calls).toEqual([[m.updateForkReady({ commit: short(next) })]]);
  });

  it("says which step the pressed build is at while it runs", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");
    writeFileSync(join(f.builds, "hold"), "");

    await checker.checkNow();

    // The stand-in is installing packages: one of the build's four steps is done.
    await vi.waitFor(
      async () =>
        expect(await checker.getStatus()).toMatchObject({
          phase: "checking",
          notice: m.updateForkBuildInstalling({ commit: short(next), branch: "main" }),
          percent: 25,
          updateAvailable: false,
        }),
      { timeout: 5_000 },
    );
    rmSync(join(f.builds, "hold"));
    await vi.waitFor(async () => expect((await checker.getStatus()).updateAvailable).toBe(true), {
      timeout: 5_000,
    });
    expect((await checker.getStatus()).phase).toBeUndefined();
  });

  it("installs nothing by itself, however many reads find a build ready", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");

    await pressAndWait(checker);
    for (let read = 0; read < 4; read++) await checker.getStatus();

    expect((await checker.getStatus()).updateAvailable).toBe(true);
    expect(f.work.save).not.toHaveBeenCalled();
    expect(f.handedOver(next)).toBe(false);
  });

  it("installs at once on Update and restart, saving the running work first", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");
    await pressAndWait(checker);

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

    await pressAndWait(checker);

    expect(existsSync(oldBundle)).toBe(true);
    expect(await checker.install()).toEqual({
      ok: false,
      problem: m.updateSourceAlreadyUpdating(),
    });

    rmSync(join(f.builds, "installing"));
    await pressAndWait(checker);

    expect(existsSync(join(f.builds, next, "Infinitary.app"))).toBe(true);
  });

  it("lets the work carry on when the installer gives up with the app still running", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");
    await pressAndWait(checker);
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
    const checker = f.start(20);
    const broken = await commit(f.repo, "fails", "broken");

    await pressAndWait(checker);
    for (let read = 0; read < 3; read++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await checker.getStatus();
    }

    expect(f.buildsMade()).toBe(1);
    expect(await checker.getStatus()).toMatchObject({
      updateAvailable: false,
      problem: m.updateForkBuildFailed({
        commit: short(broken),
        log: join(f.builds, broken, "build.log"),
      }),
    });

    await pressAndWait(checker);

    expect((await checker.getStatus()).problem).toBeDefined();
    expect(f.buildsMade()).toBe(2);
  });

  it("says a build was rolled back and does not offer it again", async () => {
    const f = await fork();
    const next = await commit(f.repo, "ok", "next");
    mkdirSync(join(f.builds, next, "Infinitary.app"), { recursive: true });
    writeFileSync(join(f.builds, next, "built"), "");
    writeFileSync(join(f.builds, "last.json"), `{"commit":"${next}","outcome":"rolled-back"}\n`);

    const checker = f.start();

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
    await pressAndWait(checker);

    await git(f.repo, ["reset", "-q", "--hard", f.installed]);

    expect(await checker.install()).toEqual({
      ok: false,
      problem: m.updateSourceNothingToTake(),
    });
    expect(f.work.save).not.toHaveBeenCalled();
    expect((await checker.getStatus()).notice).toBe(m.updateSourceUpToDate({ branch: "main" }));
  });

  // A defect a review of main found: with main unreadable at the press, Update
  // and restart saved the work and handed over the build an earlier read offered.
  it("installs nothing when main cannot be read at the press", async () => {
    const f = await fork();
    const checker = f.start();
    await commit(f.repo, "ok", "next");
    await pressAndWait(checker);
    expect((await checker.getStatus()).updateAvailable).toBe(true);

    await git(f.repo, ["update-ref", "-d", "refs/heads/main"]);

    expect(await checker.install()).toEqual({ ok: false, problem: UPDATE_PROBLEMS.checkFailed });
    expect(f.work.save).not.toHaveBeenCalled();
  });

  // A night review found the build handed over after main moved back during
  // the save, which can run for minutes; the same move before the press was refused.
  it("does not install a build that main moved back from while the work was saved", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");
    await pressAndWait(checker);
    f.work.save.mockImplementationOnce(async () => {
      await git(f.repo, ["reset", "-q", "--hard", f.installed]);
      return "saved" as const;
    });

    expect(await checker.install()).toEqual({
      ok: false,
      problem: m.updateForkNotInstalled({ commit: short(next) }),
    });
    expect(f.work.release).toHaveBeenCalledTimes(1);
    expect(f.handedOver(next)).toBe(false);
    const status = await checker.getStatus();
    expect(status).toMatchObject({
      updateAvailable: false,
      notice: m.updateSourceUpToDate({ branch: "main" }),
    });
    expect(status.phase).toBeUndefined();
  });

  // A defect found in the real app: with main unreadable, the Version row
  // offered Open the releases page, which a build of the fork has none of, so
  // the press did nothing. Try again is the one step that works.
  it("offers only Try again when main cannot be read", async () => {
    const f = await fork();
    const presses = { checking: false, busy: false, problem: null, later: null, now: Date.now() };
    const read = f.start();
    expect((await read.getStatus()).notice).toBe(m.updateSourceUpToDate({ branch: "main" }));

    await git(f.repo, ["update-ref", "-d", "refs/heads/main"]);

    const afterRead = updateStep(await read.checkNow(), presses);
    const neverRead = updateStep(await f.start().getStatus(), presses);
    for (const failed of [afterRead, neverRead]) {
      expect(failed).toMatchObject({
        state: "check-failed",
        line: UPDATE_PROBLEMS.checkFailed,
        primary: { action: "check", label: UPDATE_WORDS.retry },
      });
      expect(failed?.secondary).toBeUndefined();
    }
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
