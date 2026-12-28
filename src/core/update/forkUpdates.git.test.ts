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
import { UPDATE_PROBLEMS } from "@shared/updateWords";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openDatabase } from "../storage/db";
import { recordPersistedFormat } from "../storage/savedDataCompatibility";
import { SOURCE_RUN_COPY_DIR } from "../storage/sourceRunCopy";
import { git } from "../workspace/git";
import { keepRecordBeforeForkBuild } from "./forkRecordCopy";
import { createForkUpdateChecker, type ForkUpdateChecker, readForkBuild } from "./forkUpdates";
import { createUpdateSaving } from "./updateWork";

// The captain's ask for the fork: build main once it is past the installed
// build, and install it only on their Update and restart (the five-step fix of
// the slow self-update they approved, which dropped install-when-quiet).
// Their later ask, "Build only when I press Check for updates": nothing builds
// until that press, and the build shows its progress while it runs.
// Their redesign (INF-148): main past the installed commit is offered at once,
// Build main is the press that builds, Check for updates only reads main and
// upstream, and a timeline of running, built, main and upstream goes with it.

/**
 * Stands in for `fork/go-live.sh`, which needs a Mac and a signing identity:
 * `--build-only` waits while a `hold-start` file is in the builds folder, says
 * it is installing packages, waits while a `hold` file is there, then leaves
 * an app folder or fails as the commit's script says; `--self-update` records
 * what it was handed and waits to be told to give up.
 */
const script = (build: "ok" | "fails") => `#!/usr/bin/env bash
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
  const start = (everyMs = 60 * 60 * 1000, commit = installed, reportsStart = true) => {
    const checker = createForkUpdateChecker({
      build: { commit, repo, installPath },
      currentVersion: "0.8.17",
      dataDir,
      channel: () => "stable",
      saving: createUpdateSaving(work),
      reportsStart,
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

/** Build main, then the build it started, to its end. */
async function pressAndWait(checker: ForkUpdateChecker): Promise<void> {
  expect(await checker.install({ build: true })).toEqual({ ok: true });
  await vi.waitFor(async () => expect((await checker.getStatus()).phase).not.toBe("checking"), {
    timeout: 5_000,
  });
}

describe("the fork's updater", { timeout: 30_000 }, () => {
  it("offers main at once, and builds it only when Build main is pressed", async () => {
    const f = await fork();
    // Reads of main come due every 20 ms, so a read that builds would build here.
    const checker = f.start(20);
    expect((await checker.getStatus()).notice).toBe(m.updateSourceUpToDate({ branch: "main" }));

    const next = await commit(f.repo, "ok", "next");
    for (let read = 0; read < 5; read++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const status = await checker.getStatus();
      expect(status).toMatchObject({
        updateAvailable: true,
        latestVersion: short(next),
        source: { branch: "main", behind: 1 },
        fork: {
          running: { commit: short(f.installed) },
          main: { commit: short(next) },
          built: null,
          behind: 1,
          unbuilt: 1,
          building: false,
          failed: false,
          newOnMain: [{ commit: short(next), subject: "next" }],
        },
      });
      // Nothing is built, so nothing can be installed yet.
      expect(status.install).toBeUndefined();
    }
    // Check for updates only reads again.
    await checker.checkNow();
    expect(f.buildsMade()).toBe(0);
    expect(f.notify).not.toHaveBeenCalled();

    // The press answers at once that the build has begun. The stand-in is
    // held before its first step, which a fast machine reaches before this
    // read (GitHub's Linux machines did).
    writeFileSync(join(f.builds, "hold-start"), "");
    expect(await checker.install({ build: true })).toEqual({ ok: true });
    expect(await checker.getStatus()).toMatchObject({
      phase: "checking",
      notice: m.updateForkBuilding({ commit: short(next), branch: "main" }),
      percent: 0,
      fork: { building: true },
    });
    rmSync(join(f.builds, "hold-start"));
    await vi.waitFor(async () => expect((await checker.getStatus()).install).toBeDefined(), {
      timeout: 5_000,
    });

    expect(f.buildsMade()).toBe(1);
    expect(existsSync(join(f.builds, next, "Infinitary.app"))).toBe(true);
    expect(await checker.getStatus()).toMatchObject({
      updateAvailable: true,
      latestVersion: short(next),
      source: { branch: "main", behind: 1 },
      install: { restarts: true, asksPassword: false },
      fork: { built: { commit: short(next) }, unbuilt: 0, building: false },
    });
    expect(f.notify.mock.calls).toEqual([[m.updateForkReady({ commit: short(next) })]]);
  });

  it("says which step the pressed build is at while it runs", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");
    writeFileSync(join(f.builds, "hold"), "");

    await checker.install({ build: true });

    // The stand-in is installing packages: one of the build's four steps is done.
    await vi.waitFor(
      async () =>
        expect(await checker.getStatus()).toMatchObject({
          phase: "checking",
          notice: m.updateForkBuildInstalling({ commit: short(next), branch: "main" }),
          percent: 25,
          fork: { building: true },
        }),
      { timeout: 5_000 },
    );
    rmSync(join(f.builds, "hold"));
    await vi.waitFor(async () => expect((await checker.getStatus()).install).toBeDefined(), {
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

    expect((await checker.getStatus()).install).toBeDefined();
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

  // The approved fork panel shows no button once "the update cannot be stopped", which the
  // window reads from this phase, so it is not said while install still rereads main.
  it("says no installing until the work is saved", async () => {
    const f = await fork();
    const checker = f.start();
    await commit(f.repo, "ok", "next");
    await pressAndWait(checker);

    const pressed = checker.install();
    const during = await checker.getStatus();

    expect(during.phase).toBeUndefined();
    expect(await pressed).toEqual({ ok: true });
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
      fork: { failed: true },
    });
    expect((await checker.getStatus()).install).toBeUndefined();
  });

  // A goodnight review found Restart still offered at a kept build whose
  // install had just given up, until main was read again 30 s later; pressing
  // it answered that there was nothing to take.
  it("offers no Restart to a kept build whose install gave up, before main is read again", async () => {
    const f = await fork();
    const checker = f.start();
    const older = await commit(f.repo, "ok", "older");
    await pressAndWait(checker);
    const newest = await commit(f.repo, "ok", "newest");
    await checker.checkNow();
    expect(await checker.install()).toEqual({ ok: true });

    writeFileSync(join(f.builds, older, "give-up"), "");
    await vi.waitFor(() => expect(f.work.release).toHaveBeenCalledTimes(1), { timeout: 5_000 });

    const status = await checker.getStatus();
    expect(status).toMatchObject({
      problem: m.updateForkNotInstalled({ commit: short(older) }),
      latestVersion: short(newest),
      source: { branch: "main", behind: 2 },
      fork: {
        built: null,
        builtCommits: [],
        behind: 2,
        unbuilt: 2,
        unbuiltCommits: [
          { commit: short(newest), subject: "newest" },
          { commit: short(older), subject: "older" },
        ],
        failed: false,
      },
    });
    expect(status.install).toBeUndefined();
  });

  it("tries a failed build again only when Build main is pressed", async () => {
    const f = await fork();
    const checker = f.start(20);
    const broken = await commit(f.repo, "fails", "broken");

    await pressAndWait(checker);
    for (let read = 0; read < 3; read++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await checker.getStatus();
    }
    // Neither a read nor Check for updates asks for it again.
    await checker.checkNow();

    expect(f.buildsMade()).toBe(1);
    expect(await checker.getStatus()).toMatchObject({
      updateAvailable: true,
      problem: m.updateForkBuildFailed({
        commit: short(broken),
        log: join(f.builds, broken, "build.log"),
      }),
      fork: { failed: true, building: false },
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

    const status = await checker.getStatus();
    expect(status).toMatchObject({
      problem: m.updateForkRolledBack({ commit: short(next) }),
      fork: { built: null, failed: true },
    });
    expect(status.install).toBeUndefined();
    expect(f.work.save).not.toHaveBeenCalled();

    // Build main makes the commit again, though a folder of it is kept.
    await pressAndWait(checker);
    await vi.waitFor(async () => expect((await checker.getStatus()).install).toBeDefined(), {
      timeout: 5_000,
    });
    expect(f.buildsMade()).toBe(1);
  });

  // A goodnight review found the warning shown at every launch once main was
  // reset to the running build, with no Build main to press that clears it.
  it("drops a rolled-back build's warning once main is no longer past the running build", async () => {
    const f = await fork();
    const next = await commit(f.repo, "ok", "next");
    mkdirSync(join(f.builds, next), { recursive: true });
    writeFileSync(join(f.builds, "last.json"), `{"commit":"${next}","outcome":"rolled-back"}\n`);
    const warned = { problem: m.updateForkRolledBack({ commit: short(next) }) };

    const checker = f.start();
    // Build main can still make main again, so the warning stays.
    await checker.checkNow();
    expect(await checker.getStatus()).toMatchObject({ ...warned, fork: { failed: true } });

    await git(f.repo, ["reset", "-q", "--hard", f.installed]);
    await checker.checkNow();

    const status = await checker.getStatus();
    expect(status).toMatchObject({
      updateAvailable: false,
      notice: m.updateSourceUpToDate({ branch: "main" }),
    });
    expect(status.problem).toBeUndefined();
    checker.dispose();
    expect((await f.start().getStatus()).problem).toBeUndefined();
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
  // the press did nothing. The row offers a copy that names the branch it
  // follows Try again alone (updateStep.test.ts, "gives a source copy only
  // controls that do something"), so a failed read still names main.
  it("still names main when main cannot be read, so Try again is the way on", async () => {
    const f = await fork();
    const read = f.start();
    expect((await read.getStatus()).notice).toBe(m.updateSourceUpToDate({ branch: "main" }));

    await git(f.repo, ["update-ref", "-d", "refs/heads/main"]);

    const failed = {
      phase: "error",
      problem: UPDATE_PROBLEMS.checkFailed,
      source: { branch: "main" },
    };
    expect(await read.checkNow()).toMatchObject(failed);
    expect(await f.start().getStatus()).toMatchObject(failed);
  });

  it("keeps an older build to restart to while main has moved on", async () => {
    const f = await fork();
    const checker = f.start();
    const older = await commit(f.repo, "ok", "older");
    await pressAndWait(checker);
    const newest = await commit(f.repo, "ok", "newest");

    await checker.checkNow();

    const status = await checker.getStatus();
    expect(status).toMatchObject({
      latestVersion: short(older),
      install: { restarts: true },
      fork: {
        built: { commit: short(older) },
        main: { commit: short(newest) },
        behind: 2,
        unbuilt: 1,
      },
    });
    // Restart to the older build takes that build, not main.
    expect(await checker.install()).toEqual({ ok: true });
    await vi.waitFor(() => expect(f.handedOver(older)).toBe(true));
  });

  it("reads upstream's main only into the timeline, on Check for updates", async () => {
    const f = await fork();
    const up = join(scratchDir("fork-upstream-"), "up");
    await git(f.repo, ["clone", "-q", f.repo, up]);
    await git(up, ["config", "user.name", "Test"]);
    await git(up, ["config", "user.email", "test@example.com"]);
    await commit(up, "ok", "upstream one");
    const tip = await commit(up, "ok", "upstream two");
    await git(f.repo, ["remote", "add", "upstream", up]);
    const checker = f.start();
    // The first read is not Check for updates: it fetches in the background, and the timeline has none yet.
    expect((await checker.getStatus()).fork?.upstream ?? null).toBeNull();

    await checker.checkNow();

    const status = await checker.getStatus();
    expect(status.fork?.upstream).toMatchObject({
      commit: short(tip),
      notInMain: 2,
      commits: [
        { commit: short(tip), subject: "upstream two" },
        { commit: expect.any(String), subject: "upstream one" },
      ],
    });
    // Upstream never raises the offer, and nothing merges it.
    expect(status.updateAvailable).toBe(false);
    expect(await git(f.repo, ["rev-parse", "main"])).toContain(f.installed);

    // A fetch that fails keeps the last reading.
    await git(f.repo, ["remote", "set-url", "upstream", join(up, "gone")]);
    await checker.checkNow();
    expect((await checker.getStatus()).fork?.upstream?.commit).toBe(short(tip));
  });

  // INF-154: the branching timeline names a commit by its exact stable release tag, draws where
  // main and upstream share history, and draws a merge of upstream that the running build lacks.
  it("reads release tags, the shared base, the built and unbuilt commits and a sync into main", async () => {
    const f = await fork();
    await git(f.repo, ["tag", "v0.8.18", f.installed]);
    // An alpha is no release a person knows a commit by.
    await git(f.repo, ["tag", "v0.8.19-alpha.1", f.installed]);
    const up = join(scratchDir("fork-upstream-"), "up");
    await git(f.repo, ["clone", "-q", f.repo, up]);
    await git(up, ["config", "user.name", "Test"]);
    await git(up, ["config", "user.email", "test@example.com"]);
    await commit(up, "ok", "upstream one");
    const tip = await commit(up, "ok", "upstream two");
    await git(up, ["tag", "v0.8.19", tip]);
    await git(f.repo, ["remote", "add", "upstream", up]);
    const checker = f.start();
    const built = await commit(f.repo, "ok", "next");
    await pressAndWait(checker);
    const newest = await commit(f.repo, "ok", "newest");

    await checker.checkNow();

    const before = (await checker.getStatus()).fork;
    expect(before).toMatchObject({
      running: { commit: short(f.installed), tag: "v0.8.18" },
      built: { commit: short(built) },
      main: { commit: short(newest) },
      builtCommits: [{ subject: "next" }],
      unbuiltCommits: [{ commit: short(newest), subject: "newest" }],
      upstream: {
        commit: short(tip),
        tag: "v0.8.19",
        notInMain: 2,
        base: { commit: short(f.installed), tag: "v0.8.18" },
      },
    });
    expect(before?.built?.tag).toBeUndefined();
    expect(before?.upstream?.synced).toBeUndefined();

    await git(f.repo, [
      "merge",
      "-q",
      "--no-ff",
      "-X",
      "ours",
      "-m",
      "sync upstream",
      "upstream/main",
    ]);
    const merged = (await git(f.repo, ["rev-parse", "HEAD"])).trim();
    await checker.checkNow();

    const after = (await checker.getStatus()).fork;
    expect(after?.main.commit).toBe(short(merged));
    expect(after?.upstream).toMatchObject({
      notInMain: 0,
      base: { commit: short(tip), tag: "v0.8.19" },
      synced: { from: { commit: short(f.installed), tag: "v0.8.18" } },
    });
  });

  // INF-176: once upstream advances past the commit main last merged, main still
  // holds that sync merge until the running build includes it.
  it("keeps the sync merge after upstream moves past it, until the running build includes it", async () => {
    const f = await fork();
    await git(f.repo, ["tag", "v0.8.18", f.installed]);
    const up = join(scratchDir("fork-upstream-"), "up");
    await git(f.repo, ["clone", "-q", f.repo, up]);
    await git(up, ["config", "user.name", "Test"]);
    await git(up, ["config", "user.email", "test@example.com"]);
    await commit(up, "ok", "upstream one");
    const syncedTip = await commit(up, "ok", "upstream two");
    await git(up, ["tag", "v0.8.19", syncedTip]);
    await git(f.repo, ["remote", "add", "upstream", up]);

    await commit(f.repo, "ok", "fork work");
    const checker = f.start();
    await checker.checkNow();
    await git(f.repo, [
      "merge",
      "-q",
      "--no-ff",
      "-X",
      "ours",
      "-m",
      "sync upstream",
      "upstream/main",
    ]);
    const merged = (await git(f.repo, ["rev-parse", "HEAD"])).trim();
    const afterSync = await commit(f.repo, "ok", "after sync");

    // Upstream moves ahead after the sync merge.
    await commit(up, "ok", "upstream three");
    const newerTip = await commit(up, "ok", "upstream four");
    await checker.checkNow();

    const moved = (await checker.getStatus()).fork;
    expect(moved?.main.commit).toBe(short(afterSync));
    expect(moved?.upstream).toMatchObject({
      commit: short(newerTip),
      notInMain: 2,
      base: { commit: short(syncedTip), tag: "v0.8.19" },
      synced: { from: { commit: short(f.installed), tag: "v0.8.18" } },
    });

    // Once the running build includes the sync merge, synced clears even with upstream ahead.
    const installedSync = f.start(undefined, merged);
    await installedSync.checkNow();
    const caughtUp = (await installedSync.getStatus()).fork;
    expect(caughtUp?.upstream).toMatchObject({
      commit: short(newerTip),
      notInMain: 2,
      base: { commit: short(syncedTip), tag: "v0.8.19" },
    });
    expect(caughtUp?.upstream?.synced).toBeUndefined();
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
    const dataDir = join(root, "data");
    expect(readForkBuild(resources, dataDir)).toEqual(build);

    writeFileSync(
      join(resources, "fork-build.json"),
      JSON.stringify({ ...build, installPath: "/Applications/Infinitary.app" }),
    );
    expect(readForkBuild(resources, dataDir)).toBeNull();
  });
});

// The task's ask (INF-1042's fix): "When ZM4 moves to a new Infinitary version,
// the fork build in /Applications on a viewing Mac ... updates itself to that
// version when nobody is using it", keeping to upstream's follow
// (./appFollowsHome.ts) and a way back when a build or swap fails.
describe("the fork's updater following the home's version", { timeout: 30_000 }, () => {
  /** The installed commit carries 0.8.21; the version the home moved to is its next release tag. */
  async function released() {
    const f = await fork();
    await git(f.repo, ["tag", "v0.8.21"]);
    return f;
  }
  async function release(repo: string, version: string): Promise<string> {
    const sha = await commit(repo, "ok", `sync ${version}`);
    await git(repo, ["tag", `v${version}`]);
    return sha;
  }
  const giveUp = (builds: string, sha: string) => writeFileSync(join(builds, sha, "give-up"), "");

  it("builds main at the home's version with no press and hands it to the script", async () => {
    const f = await released();
    const next = await release(f.repo, "0.8.22");
    const checker = f.start();

    expect(await checker.follow?.("0.8.22")).toEqual({ ok: true });
    // Ready for the app to install by itself, so no notice asks for a Restart.
    expect(f.notify).not.toHaveBeenCalled();
    const installing = checker.installFollowed?.("0.8.22", () => true);
    // The stand-in's two lines reach the file one at a time.
    await vi.waitFor(
      () =>
        expect(readFileSync(join(f.builds, next, "handed-over"), "utf8")).toBe(
          `${f.installPath}\n${f.dataDir}\n`,
        ),
      { timeout: 5_000 },
    );
    expect(f.work.save).toHaveBeenCalledTimes(1);
    // The script answers only when it gave up, and the follower hears why.
    giveUp(f.builds, next);
    expect(await installing).toEqual({
      ok: false,
      problem: m.updateForkNotInstalled({ commit: short(next) }),
    });
  });

  it("takes a main that only origin holds, as after a merge on the other computer", async () => {
    const f = await released();
    const origin = scratchDir("fork-origin-");
    await git(origin, ["init", "-q", "--bare", "-b", "main"]);
    await git(f.repo, ["remote", "add", "origin", origin]);
    const next = await release(f.repo, "0.8.22");
    await git(f.repo, ["push", "-q", "origin", "main"]);
    await git(f.repo, ["reset", "-q", "--hard", f.installed]);
    await git(f.repo, ["update-ref", "-d", "refs/remotes/origin/main"]);

    expect(await f.start().follow?.("0.8.22")).toEqual({ ok: true });
    expect(existsSync(join(f.builds, next, "Infinitary.app"))).toBe(true);
  });

  it("builds nothing while no main carries the home's version", async () => {
    const f = await released();
    await release(f.repo, "0.8.22");

    expect(await f.start().follow?.("0.8.23")).toEqual({
      ok: false,
      failed: m.updateForkNoVersion({ version: "0.8.23", repo: f.repo }),
    });
    expect(f.buildsMade()).toBe(0);
  });

  it("keeps running when someone is back once the work is saved", async () => {
    const f = await released();
    const next = await release(f.repo, "0.8.22");
    const checker = f.start();
    await checker.follow?.("0.8.22");

    expect(await checker.installFollowed?.("0.8.22", () => false)).toMatchObject({
      ok: false,
      later: true,
    });
    expect(f.work.release).toHaveBeenCalledTimes(1);
    expect(f.handedOver(next)).toBe(false);
  });

  it("does not build again what the script went back from", async () => {
    const f = await released();
    const next = await release(f.repo, "0.8.22");
    await f.start().follow?.("0.8.22");
    // What go-live.sh leaves after a roll back: the app moved out, the outcome written.
    rmSync(join(f.builds, next, "Infinitary.app"), { recursive: true });
    writeFileSync(
      join(f.builds, "last.json"),
      JSON.stringify({ commit: next, outcome: "rolled-back" }),
    );

    expect(await f.start().follow?.("0.8.22")).toEqual({
      ok: false,
      failed: m.updateForkNotInstalled({ commit: short(next) }),
    });
    expect(f.buildsMade()).toBe(1);
  });

  // go-live.sh goes back to the old app unless the new one writes this.
  it("says it started only in the program that reports for the build", async () => {
    const f = await released();
    f.start(undefined, f.installed, false);
    expect(existsSync(join(f.builds, "running.json"))).toBe(false);
    f.start();
    expect(JSON.parse(readFileSync(join(f.builds, "running.json"), "utf8"))).toEqual({
      commit: f.installed,
    });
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
