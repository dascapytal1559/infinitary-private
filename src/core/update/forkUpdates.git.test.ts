import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { git } from "../workspace/git";
import { createForkUpdateChecker, type ForkUpdateChecker, readForkBuild } from "./forkUpdates";
import { createUpdateSaving } from "./updateWork";

// The captain's ask for the fork: build main when it moves past the installed
// build, restart by itself only when nothing is working, and let them force a
// restart themselves ("auto-restart when no workers are busy. But I can always
// force a restart myself").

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
  const crew = { quiet: true };
  const notify = vi.fn();
  const start = () => {
    const checker = createForkUpdateChecker({
      build: { commit: installed, repo, installPath },
      currentVersion: "0.8.17",
      dataDir,
      channel: () => "stable",
      saving: createUpdateSaving(work),
      quiet: () => crew.quiet,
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
    crew,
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
    f.crew.quiet = false;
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

  it("installs by itself only after two reads in a row find nothing working", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");
    f.crew.quiet = false;
    await checker.tick();
    await checker.tick();
    await checker.tick();
    f.crew.quiet = true;
    await checker.tick();
    f.crew.quiet = false;
    await checker.tick();
    f.crew.quiet = true;
    await checker.tick();
    expect(f.work.save).not.toHaveBeenCalled();
    expect(f.handedOver(next)).toBe(false);

    await checker.tick();

    expect(f.work.save).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(f.handedOver(next)).toBe(true));
    await vi.waitFor(() =>
      expect(readFileSync(join(f.builds, next, "handed-over"), "utf8")).toBe(
        `${f.installPath}\n${f.dataDir}\n`,
      ),
    );
    expect((await checker.getStatus()).phase).toBe("installing");
  });

  it("restarts by itself at the first two quiet reads in a row, whatever order they come in", async () => {
    const f = await fork();
    await commit(f.repo, "ok", "next");
    f.crew.quiet = false;
    await f.start().tick();
    // Withdrawn saves end the update before anything is handed over.
    f.work.save.mockImplementation(async () => "withdrawn" as never);
    const reads = 6;

    for (let order = 0; order < 2 ** reads; order++) {
      const quiet = Array.from({ length: reads }, (_, read) => ((order >> read) & 1) === 1);
      const checker = f.start();
      f.work.save.mockClear();
      let restartedAt: number | undefined;
      for (const [read, value] of quiet.entries()) {
        f.crew.quiet = value;
        await checker.tick();
        if (restartedAt === undefined && f.work.save.mock.calls.length > 0) restartedAt = read;
      }
      const pair = quiet.findIndex((value, read) => read > 0 && value && quiet[read - 1]);
      expect([quiet, restartedAt]).toEqual([quiet, pair === -1 ? undefined : pair]);
    }
    f.work.save.mockClear();
  }, 120_000);

  it("installs at once on Update and restart, saving the running work first", async () => {
    const f = await fork();
    const checker = f.start();
    const next = await commit(f.repo, "ok", "next");
    f.crew.quiet = false;
    await checker.tick();

    expect(await checker.install()).toEqual({ ok: true });

    expect(f.work.save).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(f.handedOver(next)).toBe(true));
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
    await checker.tick();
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
    f.crew.quiet = false;
    await checker.tick();

    await git(f.repo, ["reset", "-q", "--hard", f.installed]);
    f.crew.quiet = true;
    await checker.tick();
    await checker.tick();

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
