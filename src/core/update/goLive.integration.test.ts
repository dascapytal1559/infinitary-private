import { execFile, spawn } from "node:child_process";
import { X509Certificate } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commit, fork, forkUpdatersEachTest } from "../../../tests/helpers/forkCheckout";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { hostEnv } from "../hostEnv";
import { loadCatalog } from "../releaseNotes/startup";
import { noteVersion } from "../releaseTracking";
import { readSelfSource } from "../selfSource/resolve";
import { git } from "../workspace/git";
import { noteForkStarted, readForkBuild } from "./forkUpdates";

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

/** What an update names the copy it makes at this time. */
const copyName = (time: number) =>
  `infinitary.before-go-live-${new Date(time).toISOString().replace(/[-:]|\.\d+/g, "")}`;

/** Has the app at `app` name the commit it was built from, as the script writes it. */
function builtFrom(app: string, commit: string): void {
  const resources = join(app, "Contents", "Resources");
  mkdirSync(resources, { recursive: true });
  writeFileSync(
    join(resources, "fork-build.json"),
    JSON.stringify({ commit, repo: "/repo", installPath: "/Applications/Infinitary.app" }),
  );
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

    // A program whose app was updated ended failed, "the program's process
    // ended before its script did", instead of running again from its record
    // at the next start: the script signalled the program's helper process
    // beside the app, so it ended before the app's quit stopped it.
    it("lets the app stop its own helpers before it signals what is left", async () => {
      const f = install();
      f.opens(says(f.builds));
      const helper = spawn(
        "bash",
        [
          "-c",
          'exec -a "$1" sleep 60',
          "_",
          join(
            f.installPath,
            "Contents/Frameworks/Infinitary Helper.app/Contents/MacOS/Infinitary Helper",
          ),
        ],
        { env: hostEnv() },
      );
      running.push(helper.pid as number);
      const seen = join(f.root, "helper-at-quit");
      const quit = join(f.root, "quit");
      // The app's quit takes a moment before it stops its children, as the
      // core's disposal runs on the next turn of the main loop.
      program(
        quit,
        `sleep 60 &
sleeper=$!
on_term() {
  sleep 0.5
  # A helper that ended and was not yet reaped still answers kill -0.
  case "$(ps -o stat= -p "$1")" in
    "" | Z*) echo gone >"$2" ;;
    *) echo running >"$2" ;;
  esac
  kill -KILL "$1" "$sleeper" 2>/dev/null
  exit 0
}
trap 'on_term "$1" "$2"' TERM
wait "$sleeper"`,
      );
      const app = spawn(
        "bash",
        [
          "-c",
          'exec -a "$1" bash "$2" "$3" "$4"',
          "_",
          join(f.installPath, "Contents/MacOS/Infinitary"),
          quit,
          String(helper.pid),
          seen,
        ],
        { env: hostEnv() },
      );
      running.push(app.pid as number);

      await f.run();

      expect(readFileSync(seen, "utf8")).toBe("running\n");
      expect(f.installed()).toBe("new");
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

    // The captain's choice for more free space: "Keep 2 bundles", with the
    // records for a week. A Mac held ten apps, since a recent record kept its app.
    it.each([
      {
        when: "in a busy week",
        before: [
          { days: 10, record: "record" },
          { days: 6, record: "record" },
          { days: 5 },
          // An update cut short leaves the record it set aside under this name.
          { days: 3, record: "earlier-record" },
          { days: 2, record: "record" },
          { days: 1, record: "record" },
        ],
        apps: [1],
        records: [6, 3, 2, 1],
      },
      {
        when: "after a quiet week",
        before: [{ days: 20 }, { days: 10 }, { days: 9 }],
        apps: [9],
        records: [],
      },
    ])(
      "leaves the old app in the newest two copies and a record for a week $when",
      async ({ before, apps, records }) => {
        const f = install();
        const now = Date.now();
        const nameOf = (days: number) => copyName(now - days * 86_400_000);
        const commitOf = (days: number) => String(days).padStart(40, "c");
        for (const { days, record } of before) {
          const copy = join(f.root, "data", nameOf(days));
          builtFrom(join(copy, "Infinitary.app"), commitOf(days));
          writeFileSync(join(copy, "NOTE.md"), "# The way back from a go-live\n");
          if (!record) continue;
          mkdirSync(join(copy, record));
          writeFileSync(join(copy, record, "firstmate.db"), `the record ${days} days ago`);
        }
        // As a build that did not start leaves it.
        mkdirSync(join(f.root, "data", nameOf(apps[0] as number), "failed.app"));
        f.opens(says(f.builds));

        await f.run();

        const data = join(f.root, "data");
        const holding = (file: string) =>
          readdirSync(data).filter(
            (name) => name.includes("before-go-live") && existsSync(join(data, name, file)),
          );
        const [made, ...older] = holding("Infinitary.app").sort().reverse();
        expect(older).toEqual(apps.map(nameOf));
        expect(readFileSync(join(data, made as string, "NOTE.md"), "utf8")).toContain(COMMIT);
        expect(holding("failed.app")).toEqual([]);
        expect(holding("NOTE.md").sort()).toEqual(
          [...new Set([...records, ...apps])].map(nameOf).concat(made as string),
        );
        for (const days of records) {
          const copy = join(data, nameOf(days));
          const record = before.find((one) => one.days === days)?.record as string;
          expect(readFileSync(join(copy, record, "firstmate.db"), "utf8")).toBe(
            `the record ${days} days ago`,
          );
          // The record is a way back only with a build that reads it.
          if (!apps.includes(days))
            expect(readFileSync(join(copy, "NOTE.md"), "utf8")).toContain(
              `fork/go-live.sh --ref ${commitOf(days)}`,
            );
        }
      },
    );

    // The change's review: a go-live run by hand may be copying the app while
    // this one cleans up, and its copy has no note yet.
    it("leaves alone a copy another run is still making", async () => {
      const f = install();
      const theirs = join(f.root, "data", copyName(Date.now() + 3_600_000));
      builtFrom(join(theirs, "Infinitary.app"), "d".repeat(40));
      f.opens(says(f.builds));

      await f.run();

      expect(f.installed()).toBe("new");
      expect(readdirSync(theirs)).toEqual(["Infinitary.app"]);
    });

    // The same choice after an update that ended badly: each leaves a copy, of
    // the app that stayed or of part of it, and the way back is two builds still.
    it.each([
      {
        how: "did not start",
        fail: (f: ReturnType<typeof install>) => f.opens(""),
        mend: () => {},
      },
      {
        how: "could not copy the app",
        fail: (f: ReturnType<typeof install>) =>
          program(join(f.bin, "cp"), 'for to; do :; done\nmkdir -p "$to/Contents"\nexit 1'),
        mend: (f: ReturnType<typeof install>) => rmSync(join(f.bin, "cp")),
      },
    ])("keeps two different old apps when the update before $how", async ({ how, fail, mend }) => {
      const f = install();
      const data = join(f.root, "data");
      const copies = () => readdirSync(data).filter((name) => name.includes("before-go-live"));
      const [older, installed] = ["a".repeat(40), "c".repeat(40)];
      const before = copyName(Date.now() - 86_400_000);
      builtFrom(join(data, before, "Infinitary.app"), older);
      writeFileSync(join(data, before, "NOTE.md"), "# The way back from a go-live\n");
      builtFrom(f.installPath, installed);
      f.opens(says(f.builds));
      fail(f);
      await expect(f.run()).rejects.toThrow(how);
      const left = copies().find((name) => name !== before) as string;
      // A name holds whole seconds, and the next update comes later than that.
      renameSync(join(data, left), join(data, copyName(Date.now() - 3_600_000)));

      mend(f);
      f.opens(says(f.builds));
      mkdirSync(join(f.builds, COMMIT, "Infinitary.app"), { recursive: true });
      await f.run();

      const commits = copies()
        .sort()
        .map((name) => join(data, name, "Infinitary.app/Contents/Resources/fork-build.json"))
        .map((file) => JSON.parse(readFileSync(file, "utf8")).commit);
      expect(commits).toEqual([older, installed]);
    });
  },
);

/**
 * The real updater over the real installer: each commit's own go-live script
 * makes a stand-in app, and installs it with this repository's script, whose
 * `codesign`, `launchctl` and `open` are stood in.
 */
async function restartsToLatest(startSeconds: number) {
  const bin = scratchDir("go-live-tools-");
  program(join(bin, "codesign"), "exit 0");
  program(join(bin, "launchctl"), "exit 1");
  const script = `#!/bin/bash
if [ "$1" = --build-only ]; then
  repo=$3
  while [ $# -gt 0 ]; do [ "$1" = --into ] && into=$2; shift; done
  contents="$into/Infinitary.app/Contents"
  mkdir -p "$contents/Resources"
  basename "$into" >"$contents/version"
  printf '{"commit":"%s","repo":"%s","installPath":"%s"}' "$(basename "$into")" "$repo" "$FORK_INSTALL_PATH" \
    >"$contents/Resources/fork-build.json"
  exit
fi
# Unset, the installer would take the app and the data of whoever runs this test.
: "\${FORK_INSTALL_PATH:?}" "\${FORK_DATA_DIR:?}"
export PATH="${bin}:/usr/bin:/bin:/usr/sbin:/sbin"
export FORK_RUN_LABEL=inf.test.go-live FORK_START_SECONDS=${startSeconds}
exec bash "${SCRIPT}" "$@"
`;
  const f = await fork(
    { restartWork: { turns: () => [], cannotStop: () => [], atRisk: () => [] } },
    { script },
  );
  const version = join(f.installPath, "Contents", "version");
  const record = join(f.dataDir, "firstmate.db");
  mkdirSync(join(f.installPath, "Contents"), { recursive: true });
  writeFileSync(version, `${f.installed}\n`);
  mkdirSync(f.dataDir);
  writeFileSync(record, "old record");
  const opened = join(bin, "opened");
  program(join(bin, "open"), `cat "$2/Contents/version" >>"${opened}"`);

  const next = await commit(f.repo, { script }, "next");
  const app = f.start();
  /** One confirmation from a phone, and nothing more from it; ends once the installer opened the new build. */
  const confirm = async () => {
    const { offer } = (await app.toLatest?.offer()) ?? {};
    if (!offer) throw new Error("nothing was offered");
    const { id, target, running } = offer;
    expect(app.toLatest?.start({ offer: id, target, running }, "Pocket phone").started).toBe(true);
    // The installer stops the app before it opens the new build; this one runs in the test itself.
    await vi.waitFor(() => expect(existsSync(opened)).toBe(true), {
      timeout: 20_000,
      interval: 50,
    });
    app.dispose();
  };
  const opens = (commits: string[]) =>
    vi.waitFor(() => expect(readFileSync(opened, "utf8").trim().split("\n")).toEqual(commits), {
      timeout: 20_000,
      interval: 50,
    });
  /** The app in place, past the end of its own start, as `src/main/app.ts` says it. */
  const startDone = () =>
    noteForkStarted({
      packaged: true,
      resourcesDir: join(f.installPath, "Contents", "Resources"),
      userDataDir: f.dataDir,
    });
  return { ...f, next, bin, record, opened, confirm, opens, startDone, version };
}

// The person's ask: "I just want the ability to be able to remotely command a
// restart to the latest so Infinitary can be up to date by the time I get to
// the desk." What the phone reads afterwards comes from the app that opened
// the saved data, whichever build that is.
describe.runIf(process.platform === "darwin")(
  "Restart to latest through the installer",
  { timeout: 60_000 },
  () => {
    forkUpdatersEachTest();

    it("puts the confirmed commit in place, and says so once that build's start is done", async () => {
      const f = await restartsToLatest(20);
      await f.confirm();
      await f.opens([f.next]);

      const updated = f.start(undefined, f.next);

      // The installer still waits for the new build's word, so nothing says done yet.
      expect(updated.toLatest?.state().run?.state).toBe("restarting");
      await f.startDone();
      await vi.waitFor(() => expect(updated.toLatest?.state().run?.state).toBe("done"), {
        timeout: 10_000,
      });
      expect(updated.toLatest?.state()).toMatchObject({ running: f.next, run: { target: f.next } });
      expect(readFileSync(f.version, "utf8").trim()).toBe(f.next);
      expect(readFileSync(f.record, "utf8")).toBe("old record");
    });

    it("puts the old build and its data back when the new one's start never ends, and says that", async () => {
      const f = await restartsToLatest(2);
      const read = join(f.bin, "read");
      // The new build keeps the record and changes it, and the installer's wait for its word
      // begins once the test has read what its updater says meanwhile.
      program(
        join(f.bin, "open"),
        `cat "$2/Contents/version" >>"${f.opened}"
if [ "$(cat "$2/Contents/version")" = ${f.next} ]; then
  mkdir -p "${f.dataDir}/before-source-run"
  cp "${f.record}" "${f.dataDir}/before-source-run/firstmate.db"
  echo migrated >"${f.record}"
  for _ in $(seq 200); do [ -f "${read}" ] && break; sleep 0.1; done
fi`,
      );
      await f.confirm();
      const failing = f.start(undefined, f.next);
      expect(failing.toLatest?.state().run?.state).toBe("restarting");
      failing.dispose();
      writeFileSync(read, "");
      await f.opens([f.next, f.installed]);

      const back = f.start();

      await vi.waitFor(() => expect(back.toLatest?.state().run?.state).toBe("rolled-back"), {
        timeout: 10_000,
      });
      expect(back.toLatest?.state()).toMatchObject({
        running: f.installed,
        run: { target: f.next },
      });
      expect(readFileSync(f.version, "utf8").trim()).toBe(f.installed);
      expect(readFileSync(f.record, "utf8")).toBe("old record");
    });
  },
);

/**
 * A repository to build and the build's tools: packaging leaves an app of the tagged version,
 * and this repository's own scripts write the notes it carries.
 */
async function buildable(root: string) {
  const bin = join(root, "bin");
  const repo = join(root, "repo");
  const installPath = join(root, "Applications", "Infinitary.app");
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

  program(
    join(bin, "pnpm"),
    `if [ "$2" = electron-builder ]; then
  app=dist/mac-universal/Infinitary.app/Contents
  mkdir -p "$app/Resources" "$app/MacOS"
  cp -R packaging/generated/. "$app/Resources"
  : >"$app/MacOS/Infinitary Background"
  /usr/libexec/PlistBuddy -c "Add :CFBundleShortVersionString string 0.8.17" "$app/Info.plist"
fi`,
  );
  // node still runs the script's own one-line programs, and an index of one file
  // stands in for the app's source, its version named by upstream's own rule.
  const indexer = join(root, "indexer.mjs");
  writeFileSync(
    indexer,
    `import { mkdirSync, writeFileSync } from "node:fs";
import { selfMapVersion } from ${JSON.stringify(resolve("scripts/generate-self-source.mjs"))};
const map = { version: selfMapVersion("0.1.30"), commit: "${COMMIT}", modules: { "app.ts": "out/main" } };
mkdirSync("packaging/generated/self-source", { recursive: true });
writeFileSync("packaging/generated/self-source/app.ts", "");
for (const folder of ["generated", "generated/self-source"])
  writeFileSync(\`packaging/\${folder}/self-map.json\`, JSON.stringify(map));
`,
  );
  program(
    join(bin, "node"),
    `case "$1" in
  scripts/generate-self-source.mjs) exec "${process.execPath}" "${indexer}" ;;
  fork/change-log.ts | scripts/release-notes.ts)
    script="${resolve(".")}/$1"
    shift
    exec "${process.execPath}" "$script" "$@" ;;
  scripts/*) exit 0 ;;
esac
exec "${process.execPath}" "$@"`,
  );
  program(join(bin, "xattr"), `[ "$1" != -p ]`);
  program(join(bin, "codesign"), "exit 0");
  program(join(bin, "go"), "exit 0");

  const goLive = (args: string[], env: Record<string, string>) =>
    promisify(execFile)("bash", [SCRIPT, ...args], {
      env: {
        // The change log reads the installed app, so no build here looks at this Mac's own.
        ...hostEnv({ TMPDIR: root, FORK_INSTALL_PATH: installPath, ...env }),
        PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
      },
    });
  return { bin, repo, installPath, goLive };
}

// A checkout moved, with a link left at its old path: the app's updater hands the
// script the path the last build recorded, so a link would be recorded for good.
describe.runIf(process.platform === "darwin")("building the fork", { timeout: 30_000 }, () => {
  it("records the checkout's real folder when it is handed a linked one", async () => {
    const root = scratchDir("go-live-");
    const linked = join(root, "linked");
    const into = join(root, "into");
    const { repo, installPath, goLive } = await buildable(root);
    symlinkSync(repo, linked);

    await goLive(["--build-only", "--repo", linked, "--into", into], { FORK_SIGN_IDENTITY: "-" });

    // Read as the installed app reads it, from where it was built to install into.
    const resources = join(installPath, "Contents", "Resources");
    mkdirSync(resources, { recursive: true });
    copyFileSync(
      join(into, "Infinitary.app", "Contents", "Resources", "fork-build.json"),
      join(resources, "fork-build.json"),
    );
    expect(readForkBuild(resources, join(root, "data"))?.repo).toBe(realpathSync(repo));
  });

  // INF-402's approved audit, F03: the installed app reported its own source
  // unavailable, its index saying 0.1.30 beside an app at the tag's version.
  it("makes an app that can read its own source", async () => {
    const root = scratchDir("go-live-");
    const into = join(root, "into");
    const { repo, goLive } = await buildable(root);

    await goLive(["--build-only", "--repo", repo, "--into", into], { FORK_SIGN_IDENTITY: "-" });

    const resourcesPath = join(into, "Infinitary.app", "Contents", "Resources");
    const app = { isPackaged: true, resourcesPath, appPath: "", computer: "Mac" };
    expect(readSelfSource({ ...app, version: "0.8.17" })).toMatchObject({
      availability: "available",
      version: "0.8.17",
    });
  });

  // The captain's ask for a change log on a build's first start, in the sentence each change's
  // note wrote (INF-589, row 9), and the plan's rule that a failed one never stops a build.
  describe("its change log", () => {
    /** Builds one fix past a release, over an installed app built from `installed` of the release's commit. */
    async function rebuilt(installed: (released: string) => string) {
      const root = scratchDir("go-live-");
      const into = join(root, "into");
      const { repo, installPath, goLive } = await buildable(root);
      const released = (await git(repo, ["rev-parse", "HEAD"])).trim();
      const resources = join(installPath, "Contents", "Resources");
      mkdirSync(resources, { recursive: true });
      writeFileSync(
        join(resources, "fork-build.json"),
        JSON.stringify({ commit: installed(released) }),
      );
      await promisify(execFile)(
        "/usr/libexec/PlistBuddy",
        [
          "-c",
          "Add :CFBundleShortVersionString string 0.8.17",
          join(installPath, "Contents", "Info.plist"),
        ],
        { env: hostEnv() },
      );
      writeFileSync(
        // A bare file name here would read as this project's own page, and every change to that page would run this
        // file on a Mac (scripts/unit-reach.ts).
        `${repo}/FORK.md`,
        "\n## Every departure from upstream\n\n| File | Does | Why | Area |\n| --- | --- | --- | --- |\n| Project suns | Draws them | He asked | Home page |\n",
      );
      mkdirSync(join(repo, "release-notes", "changes"), { recursive: true });
      writeFileSync(
        join(repo, "release-notes", "changes", "fork-suns-centered.json"),
        JSON.stringify({
          entries: [
            {
              id: "fork-suns-centered",
              kind: "feature",
              title: "Project suns",
              body: "Each project sits at the center of its crew.",
              area: "fork",
              noPicture: "A fork build's note shows no pictures.",
              noDocsSite: "This fork publishes no help site.",
              provenance: { origin: "change" },
            },
          ],
          exclusions: [],
        }),
      );
      await git(repo, ["add", "-A"]);
      await git(repo, [
        ...["commit", "-q", "-m"],
        "feat(crew): put each project at the center\n\nFork-Feature: project-suns",
      ]);
      const built = (await git(repo, ["rev-parse", "HEAD"])).trim();
      const { stdout } = await goLive(["--build-only", "--repo", repo, "--into", into], {
        FORK_SIGN_IDENTITY: "-",
      });
      const carried = join(into, "Infinitary.app", "Contents", "Resources");
      const version = noteVersion(carried, "0.8.17");
      return { built, stdout, version, load: loadCatalog(carried, version) };
    }

    it("carries what changed since the installed app", async () => {
      const { built, version, load } = await rebuilt((released) => released);

      expect(version).toBe(`0.8.17+${built.slice(0, 7)}`);
      expect(load).toMatchObject({
        kind: "ok",
        catalog: {
          entries: [
            { title: "Project suns", body: "Each project sits at the center of its crew." },
          ],
          releases: [{ version: "0.8.17" }, { version }],
        },
      });
    });

    it("gives way to upstream's placeholder, and the build goes on, when the installed commit is unknown", async () => {
      const { stdout, version, load } = await rebuilt(() => "c".repeat(40));

      expect(stdout).toContain("no change log");
      expect(stdout).toContain("built and signed 0.8.17");
      expect(version).toBe("0.8.17");
      expect(load).toEqual({ kind: "unavailable" });
    });
  });
});

// The captain's approved plan for permissions that last: a renewed certificate
// is picked with nothing edited, the build it signs keeps the permissions given
// to the last one, and no data moves. Another team's app is never the fork, and
// INF-402's approved audit has the script refuse it, saying what passes.
describe.runIf(process.platform === "darwin")("going live by hand", { timeout: 60_000 }, () => {
  const SIGNING = resolve("tests/fixtures/go-live-signing.mjs");
  // The team on the certificate that signs the installed app.
  const TEAM = "JADLCCYMHV";

  /** A Mac holding certificates, an app to replace and a data folder. */
  async function mac() {
    const root = scratchDir("go-live-");
    const keychain = join(root, "keychain");
    const dataDir = join(root, "data", "infinitary");
    for (const dir of [keychain, dataDir, join(root, "Applications")])
      mkdirSync(dir, { recursive: true });
    writeFileSync(join(dataDir, "firstmate.db"), "the record");
    const { bin, repo, installPath, goLive } = await buildable(root);
    const signing = `exec "${process.execPath}" "${SIGNING}" "${keychain}"`;
    for (const tool of ["codesign", "security"])
      program(join(bin, tool), `${signing} ${tool} "$@"`);

    const run = promisify(execFile);
    /** Adds a certificate to the keychain, and returns its SHA-1. */
    const issue = async (name: string, team: string, days: number) => {
      const pem = join(root, "issued.pem");
      const subject = `/CN=${name}/OU=${team}`;
      await run(
        "/usr/bin/openssl",
        [
          ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(root, "key.pem")],
          ...["-subj", subject, "-days", String(days), "-out", pem],
        ],
        { env: hostEnv() },
      );
      const sha1 = new X509Certificate(readFileSync(pem)).fingerprint.replaceAll(":", "");
      renameSync(pem, join(keychain, `${sha1}.pem`));
      return sha1;
    };
    const env = { FORK_DATA_DIR: dataDir };
    /** Puts an app this script builds, signed with `sha1`, where the app installs. */
    const installSignedBy = async (sha1: string) => {
      await goLive(["--build-only", "--repo", repo, "--into", join(root, "Applications")], {
        ...env,
        FORK_SIGN_IDENTITY: sha1,
      });
    };
    const byHand = () => goLive(["--repo", repo], env);
    const satisfies = (file: string, rule: string) =>
      run(join(bin, "codesign"), ["--verify", `-R=${rule}`, file], { env: hostEnv() }).then(
        () => true,
        () => false,
      );
    /** Puts an app another team signed where the app installs, and returns its signer. */
    const installAnothers = async (signer: string) => {
      // Built by the captain's team first: the script signs with no other.
      await installSignedBy(await issue("Apple Development: captain (AAAAAAAAAA)", TEAM, 30));
      const theirs = await issue(signer, "Y44V95NP6K", 700);
      const signature = join(installPath, "Contents", "signature.pem");
      copyFileSync(join(keychain, `${theirs}.pem`), signature);
      return theirs;
    };
    return {
      ...{ root, bin, dataDir, installPath, issue, installSignedBy, installAnothers },
      ...{ byHand, satisfies },
    };
  }

  const signerOf = (app: string) =>
    new X509Certificate(
      readFileSync(join(app, "Contents", "signature.pem")),
    ).fingerprint.replaceAll(":", "");

  it("signs with the renewed certificate, keeps the last build's permissions and moves no data", async () => {
    const f = await mac();
    const present = await f.issue("Apple Development: captain (AAAAAAAAAA)", TEAM, 30);
    await f.installSignedBy(present);
    const background = join("Contents", "MacOS", "Infinitary Background");
    // What macOS stored with each permission: the rule of the build it was given to.
    const stored = [join("Contents", "signature"), background].map((file) =>
      readFileSync(join(f.installPath, `${file}.requirement`), "utf8"),
    );
    const renewed = await f.issue("Apple Development: captain (BBBBBBBBBB)", TEAM, 395);
    await f.issue("Apple Development: work (CCCCCCCCCC)", "OTHERTEAM1", 700);

    await f.byHand();

    expect(signerOf(f.installPath)).toBe(renewed);
    expect(await f.satisfies(f.installPath, stored[0] as string)).toBe(true);
    expect(await f.satisfies(join(f.installPath, background), stored[1] as string)).toBe(true);
    expect(readFileSync(join(f.dataDir, "firstmate.db"), "utf8")).toBe("the record");
    const beside = readdirSync(join(f.root, "data")).filter((name) => name !== "infinitary");
    expect(beside).toEqual([expect.stringContaining("before-go-live")]);
  });

  it.each([
    { whose: "the stock app", signer: "Developer ID Application: Infinitary Labs, Inc." },
    { whose: "another person's build of this fork", signer: "Apple Development: someone" },
  ])("refuses to replace $whose, and installs once it is moved away", async ({ signer }) => {
    const f = await mac();
    const theirs = await f.installAnothers(signer);

    // Before a build, which would say so on standard output.
    await expect(f.byHand()).rejects.toMatchObject({
      stdout: "",
      stderr: expect.stringMatching(
        new RegExp(`Move that app out of ${join(f.root, "Applications")},[^]*${f.dataDir}`),
      ),
    });

    expect(signerOf(f.installPath)).toBe(theirs);
    expect(readdirSync(join(f.root, "data"))).toEqual(["infinitary"]);

    renameSync(f.installPath, join(f.root, "moved.app"));
    await f.byHand();

    expect(signerOf(f.installPath)).not.toBe(theirs);
    expect(readFileSync(join(f.dataDir, "firstmate.db"), "utf8")).toBe("the record");
  });

  it("refuses an app another team signed that was put there while it built", async () => {
    const f = await mac();
    const theirs = await f.installAnothers("Developer ID Application: Infinitary Labs, Inc.");
    const waiting = join(f.root, "waiting.app");
    renameSync(f.installPath, waiting);
    // The script takes the installation mark off once the app is packaged.
    program(
      join(f.bin, "xattr"),
      `[ ! -d "${waiting}" ] || mv "${waiting}" "${f.installPath}"\n[ "$1" != -p ]`,
    );

    await expect(f.byHand()).rejects.toThrow("Move that app out of");

    expect(signerOf(f.installPath)).toBe(theirs);
    expect(readdirSync(join(f.root, "data"))).toEqual(["infinitary"]);
  });
});
