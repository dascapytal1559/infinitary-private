import { execFile, spawn } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { hostEnv } from "../hostEnv";
import { git } from "../workspace/git";
import { readForkBuild } from "./forkUpdates";

// The captain's report that the app closed for its update and did not reopen,
// and the fix they approved: the way back holds no working copies, the app
// reopens in front, and a copy opened meanwhile is stopped before the swap.

const SCRIPT = resolve("fork/go-live.sh");
const COMMIT = "b".repeat(40);

const running: number[] = [];
afterEach(() => {
  for (const pid of running.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Already stopped by the script.
    }
  }
});

function program(path: string, body: string): void {
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
}

/** An installed app, a built one and a data folder, with `open`, `codesign` and `launchctl` stood in. */
function install() {
  const root = scratchDir("go-live-");
  const bin = join(root, "bin");
  const installPath = join(root, "Applications", "Infinitary.app");
  const dataDir = join(root, "data", "infinitary");
  const builds = `${dataDir}.fork-builds`;
  const built = join(builds, COMMIT, "Infinitary.app");
  for (const dir of [bin, join(installPath, "Contents"), join(built, "Contents")])
    mkdirSync(dir, { recursive: true });
  writeFileSync(join(installPath, "Contents", "version"), "old");
  writeFileSync(join(built, "Contents", "version"), "new");
  mkdirSync(join(dataDir, "worktrees", "a"), { recursive: true });
  writeFileSync(join(dataDir, "worktrees", "a", "file"), "a crewmate's work");
  writeFileSync(join(dataDir, "firstmate.db"), "old record");
  program(join(bin, "codesign"), "exit 0");
  program(join(bin, "launchctl"), "exit 1");

  const run = async () =>
    promisify(execFile)("bash", [SCRIPT, "--self-update", join(builds, COMMIT)], {
      // Set over `hostEnv`, which keeps its own search path, so the stand-ins come first.
      env: {
        ...hostEnv({
          FORK_INSTALL_PATH: installPath,
          FORK_DATA_DIR: dataDir,
          FORK_RUN_LABEL: "inf.test.go-live",
          FORK_START_SECONDS: "2",
        }),
        PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
      },
    });
  const backup = () => {
    const name = readdirSync(join(root, "data")).find((entry) => entry.includes("before-go-live"));
    return join(root, "data", name as string);
  };
  /** The new build as `open` starts it: what it does to the data, then what it says. */
  const opens = (body: string) =>
    program(join(bin, "open"), `echo "$*" >>"${root}/opened"\n${body}`);
  const installed = () => readFileSync(join(installPath, "Contents", "version"), "utf8");
  return { root, bin, installPath, dataDir, builds, run, backup, opens, installed };
}

const says = (builds: string) => `echo '{"commit":"${COMMIT}"}' >"${builds}/running.json"`;

// The script reads macOS's process list and clones with `cp -c`.
// The budget covers a failed start, which waits out the script's start window.
describe.runIf(process.platform === "darwin")(
  "installing a build of the fork",
  { timeout: 30_000 },
  () => {
    it("copies the old app and none of the saved data, and reopens the app in front", async () => {
      const f = install();
      f.opens(says(f.builds));
      const window = spawn(
        "bash",
        ["-c", 'exec -a "$1" sleep 60', "_", join(f.installPath, "Contents/MacOS/Infinitary")],
        { env: hostEnv() },
      );
      running.push(window.pid as number);

      await f.run();

      expect(f.installed()).toBe("new");
      expect(readdirSync(f.backup()).sort()).toEqual(["Infinitary.app", "NOTE.md"]);
      expect(readFileSync(join(f.root, "opened"), "utf8")).toBe(`-a ${f.installPath}\n`);
    });

    it("stops a copy opened meanwhile before it replaces the app", async () => {
      const f = install();
      f.opens(says(f.builds));
      const pidFile = join(f.root, "opened-meanwhile");
      const replacedUnderIt = join(f.root, "replaced-under-it");
      // The copy of the old app is the step someone has time to open it during.
      program(
        join(f.bin, "cp"),
        `(exec -a "${f.installPath}/Contents/MacOS/Infinitary" sleep 20) </dev/null >/dev/null 2>&1 &
echo $! >"${pidFile}"
exec /bin/cp "$@"`,
      );
      // The swap begins by moving the installed app away.
      program(
        join(f.bin, "mv"),
        `if [ "$1" = "${f.installPath}" ] && kill -0 "$(cat "${pidFile}")" 2>/dev/null; then
  : >"${replacedUnderIt}"
fi
exec /bin/mv "$@"`,
      );

      await f.run();

      running.push(Number(readFileSync(pidFile, "utf8")));
      expect(existsSync(replacedUnderIt)).toBe(false);
      expect(f.installed()).toBe("new");
      // It had a window, so the new build opens one.
      expect(readFileSync(join(f.root, "opened"), "utf8")).toBe(`-a ${f.installPath}\n`);
    });

    it("goes back to the old app and the record the failed build kept, touching nothing else", async () => {
      const f = install();
      const record = join(f.dataDir, "firstmate.db");
      // The new build keeps the record, migrates it, and never says it started.
      f.opens(`if [ ! -e "${f.root}/failed-once" ]; then
  : >"${f.root}/failed-once"
  mkdir -p "${f.dataDir}/before-source-run"
  cp "${record}" "${f.dataDir}/before-source-run/firstmate.db"
  echo migrated >"${record}"
  echo "newer log" >"${record}-wal"
fi`);

      await expect(f.run()).rejects.toThrow("did not start");

      expect(f.installed()).toBe("old");
      expect(readFileSync(record, "utf8")).toBe("old record");
      expect(existsSync(`${record}-wal`)).toBe(false);
      expect(readFileSync(join(f.dataDir, "worktrees", "a", "file"), "utf8")).toBe(
        "a crewmate's work",
      );
    });

    it("leaves the record as it is when the failed build kept no copy, though an earlier one exists", async () => {
      const f = install();
      mkdirSync(join(f.dataDir, "before-source-run"), { recursive: true });
      writeFileSync(join(f.dataDir, "before-source-run", "firstmate.db"), "a much older record");
      f.opens(`echo "written since" >"${f.dataDir}/firstmate.db"`);

      await expect(f.run()).rejects.toThrow("did not start");

      expect(f.installed()).toBe("old");
      expect(readFileSync(join(f.dataDir, "firstmate.db"), "utf8")).toBe("written since\n");
      expect(readFileSync(join(f.dataDir, "before-source-run", "firstmate.db"), "utf8")).toBe(
        "a much older record",
      );
    });

    // The captain's ask for more free space: an update keeps the newest three
    // copies, and for a week one that holds the record.
    it.each([
      {
        when: "in a busy week",
        before: [
          { days: 10, record: true },
          { days: 6, record: true },
          { days: 5, record: false },
          { days: 3, record: false },
          { days: 2, record: false },
          { days: 1, record: false },
        ],
        stay: [6, 2, 1],
      },
      {
        when: "after a quiet week",
        before: [
          { days: 20, record: false },
          { days: 10, record: false },
          { days: 9, record: false },
        ],
        stay: [10, 9],
      },
    ])("leaves the newest three copies and a recent record $when", async ({ before, stay }) => {
      const f = install();
      const now = Date.now();
      const nameOf = (days: number) =>
        `infinitary.before-go-live-${new Date(now - days * 86_400_000).toISOString().replace(/[-:]|\.\d+/g, "")}`;
      for (const { days, record } of before) {
        const copy = join(f.root, "data", nameOf(days));
        mkdirSync(join(copy, "Infinitary.app"), { recursive: true });
        if (record) mkdirSync(join(copy, "record"));
      }
      f.opens(says(f.builds));

      await f.run();

      const left = readdirSync(join(f.root, "data")).filter((name) =>
        name.includes("before-go-live"),
      );
      const [made, ...older] = left.sort().reverse();
      expect(older.reverse()).toEqual(stay.map(nameOf));
      expect(readdirSync(join(f.root, "data", made as string))).toContain("Infinitary.app");
    });
  },
);

// A checkout moved, with a link left at its old path: the app's updater hands the
// script the path the last build recorded, so a link would be recorded for good.
describe.runIf(process.platform === "darwin")("building the fork", { timeout: 30_000 }, () => {
  it("records the checkout's real folder when it is handed a linked one", async () => {
    const root = scratchDir("go-live-");
    const bin = join(root, "bin");
    const repo = join(root, "repo");
    const linked = join(root, "linked");
    const installPath = join(root, "Applications", "Infinitary.app");
    const into = join(root, "into");
    for (const dir of [bin, join(repo, "packaging")]) mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(repo, "packaging", "mac-installation.json"),
      JSON.stringify({ attribute: "inf.test.receipt", path: "Contents/Resources/receipt" }),
    );
    await git(repo, ["init", "-q", "-b", "main"]);
    await git(repo, ["config", "user.name", "Test"]);
    await git(repo, ["config", "user.email", "test@example.com"]);
    await git(repo, ["add", "-A"]);
    await git(repo, ["commit", "-q", "-m", "release"]);
    await git(repo, ["tag", "v0.8.17"]);
    symlinkSync(repo, linked);

    // The build's tools: packaging leaves an app of the tagged version, and
    // node still runs the script's own one-line programs.
    program(
      join(bin, "pnpm"),
      `if [ "$2" = electron-builder ]; then
  app=dist/mac-universal/Infinitary.app/Contents
  mkdir -p "$app/Resources"
  /usr/libexec/PlistBuddy -c "Add :CFBundleShortVersionString string 0.8.17" "$app/Info.plist"
fi`,
    );
    program(
      join(bin, "node"),
      `case "$1" in scripts/*) exit 0 ;; esac\nexec "${process.execPath}" "$@"`,
    );
    program(join(bin, "xattr"), `[ "$1" != -p ]`);
    program(join(bin, "codesign"), "exit 0");
    program(join(bin, "go"), "exit 0");

    await promisify(execFile)("bash", [SCRIPT, "--build-only", "--repo", linked, "--into", into], {
      env: {
        ...hostEnv({
          FORK_INSTALL_PATH: installPath,
          FORK_SIGN_IDENTITY: "-",
          TMPDIR: root,
        }),
        PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
      },
    });

    // Read as the installed app reads it, from where it was built to install into.
    const resources = join(installPath, "Contents", "Resources");
    mkdirSync(resources, { recursive: true });
    copyFileSync(
      join(into, "Infinitary.app", "Contents", "Resources", "fork-build.json"),
      join(resources, "fork-build.json"),
    );
    expect(readForkBuild(resources)?.repo).toBe(realpathSync(repo));
  });
});
