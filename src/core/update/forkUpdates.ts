import { type ChildProcess, spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import type { UpdateChannel, UpdateInstallResult, UpdateStatus } from "@shared/update";
import { UPDATE_LATER, UPDATE_PROBLEMS } from "@shared/updateWords";
import { z } from "zod";
import { holderAlive } from "../helper/lock";
import { hostEnv } from "../hostEnv";
import {
  formatChangeDue,
  keepRecordBeforeSourceRun,
  SOURCE_RUN_COPY_DIR,
} from "../storage/sourceRunCopy";
import { git } from "../workspace/git";
import type { UpdateChecker } from "./updateChecker";
import { type UpdateSaving, withUpdateWork } from "./updateWork";

/**
 * The fork's own update mode (FORK.md, "Updating itself"): a build
 * `fork/go-live.sh` installed follows `main` of the checkout it was built
 * from. Only Check for updates builds main once it is past the installed
 * commit, with that commit's own go-live script, into a folder beside the
 * data folder, saying which step the build is at; then it offers Update and
 * restart, which alone installs it, saving running work first as an
 * installed update does. The script stops the app, keeps a copy, swaps the
 * build in, starts it again and goes back when it does not start.
 */

const FILE = "fork-build.json";
const BRANCH = "main";
/** How long a read of main stands before a status reads it again. */
const EVERY_MS = 30_000;
/** Holds the process id of the go-live script while it installs a build. */
const INSTALLING_FILE = "installing";
/** In the record copy: the build it was kept before. */
const KEPT_FOR_FILE = "fork-commit";
/** In a build's folder: the step its go-live script is at (`FORK_BUILD_PROGRESS`). */
const PROGRESS_FILE = "progress";

const forkBuildSchema = z.object({
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  repo: z.string().min(1),
  installPath: z.string().min(1),
});
export type ForkBuild = z.infer<typeof forkBuildSchema>;

const lastSchema = z.object({
  commit: z.string(),
  outcome: z.enum(["installed", "rolled-back", "not-installed"]),
});

/**
 * What the go-live script writes as each step of a build starts: the step's
 * name and how many of its steps are done. A newer commit's script may name
 * a step this copy does not know; its share still counts.
 */
const progressSchema = z
  .object({
    step: z.string(),
    done: z.number().int().min(0),
    of: z.number().int().min(1),
  })
  .refine((progress) => progress.done < progress.of);

const STEP_WORDS: Record<string, (words: { commit: string; branch: string }) => string> = {
  copy: m.updateForkBuildCopying,
  install: m.updateForkBuildInstalling,
  build: m.updateForkBuildPackaging,
  sign: m.updateForkBuildSigning,
};

/**
 * What `go-live.sh` wrote into the bundle at `resourcesDir`, or null. A build
 * run from anywhere but the place it was built to install into, such as one
 * `--build-only` kept, never updates itself.
 */
export function readForkBuild(resourcesDir: string): ForkBuild | null {
  try {
    const build = forkBuildSchema.parse(JSON.parse(readFileSync(join(resourcesDir, FILE), "utf8")));
    // i18n-exempt: a folder's name inside the app bundle
    const resources = join(build.installPath, "Contents", "Resources");
    return resourcesDir === resources ? build : null;
  } catch {
    return null;
  }
}

/**
 * Before a build of the fork first opens a record it would migrate, it keeps
 * upstream's copy of the record (`keepRecordBeforeSourceRun`), which is what
 * `go-live.sh` restores when the build does not start. A second start of the
 * same build keeps that first copy: the record may be part migrated by then.
 */
export function keepRecordBeforeForkBuild(
  dataDir: string,
  build: ForkBuild,
  copy?: (from: string, to: string) => void,
): string | null {
  if (!formatChangeDue(dataDir)) return null;
  const mark = join(dataDir, SOURCE_RUN_COPY_DIR, KEPT_FOR_FILE);
  if (existsSync(mark) && readFileSync(mark, "utf8") === build.commit) return null;
  const kept = keepRecordBeforeSourceRun(dataDir, copy);
  if (kept) writeFileSync(join(kept, KEPT_FOR_FILE), build.commit);
  return kept;
}

export type ForkUpdateOptions = {
  build: ForkBuild;
  currentVersion: string;
  /** The data folder; builds are kept in `<dataDir>.fork-builds` beside it. */
  dataDir: string;
  channel: () => UpdateChannel;
  /** Saves the crew's work before the copy is replaced (`createUpdateSaving`). */
  saving: UpdateSaving;
  /** True in the program that runs the crew, which a build it installed reports to. */
  runsCrew?: boolean;
  /** Says a build is ready, where this computer can. */
  notify?: (words: string) => void;
  everyMs?: number;
  now?: () => number;
};

export type ForkUpdateChecker = UpdateChecker & { dispose: () => void };

type Read = { main: string; ready: string | null; behind: number };

const short = (commit: string) => commit.slice(0, 7);

export function createForkUpdateChecker(options: ForkUpdateOptions): ForkUpdateChecker {
  const { build, saving } = options;
  const now = options.now ?? Date.now;
  const builds = `${options.dataDir}.fork-builds`;
  const dirOf = (commit: string) => join(builds, commit);
  const failed = (commit: string) => existsSync(join(dirOf(commit), "failed"));
  // A roll back moves the app out of its build, which is then to be made again.
  const built = (commit: string) =>
    existsSync(join(dirOf(commit), "built")) && existsSync(join(dirOf(commit), "Infinitary.app"));

  let read: Read | undefined;
  let checkedAt: number | undefined;
  let checkFailed = false;
  // Set before the script starts, so a status read right after the press says it builds.
  let building: { commit: string; child?: ChildProcess } | undefined;
  let installing = false;
  let problem: string | undefined;

  mkdirSync(builds, { recursive: true });
  // The script waits for this: the build it installed has opened the saved data.
  if (options.runsCrew)
    writeFileSync(join(builds, "running.json"), `${JSON.stringify({ commit: build.commit })}\n`);
  const last = readLast();
  if (last && last.outcome !== "installed" && last.commit !== build.commit) {
    problem =
      last.outcome === "rolled-back"
        ? m.updateForkRolledBack({ commit: short(last.commit) })
        : m.updateForkNotInstalled({ commit: short(last.commit) });
    // Not tried again by itself; Check for updates asks for it once more.
    if (existsSync(dirOf(last.commit))) writeFileSync(join(dirOf(last.commit), "failed"), "");
  }

  function readLast() {
    try {
      return lastSchema.parse(JSON.parse(readFileSync(join(builds, "last.json"), "utf8")));
    } catch {
      return null;
    }
  }

  /** Whether a go-live script is installing now, one this program may not have started. */
  function installRunning(): boolean {
    const path = join(builds, INSTALLING_FILE);
    try {
      const pid = Number.parseInt(readFileSync(path, "utf8"), 10);
      return pid > 0 && holderAlive(path, pid);
    } catch {
      return false;
    }
  }

  const repoGit = (...args: string[]) => git(build.repo, args);

  const descends = async (from: string, to: string): Promise<boolean> => {
    try {
      await repoGit("merge-base", "--is-ancestor", from, to);
      return true;
    } catch {
      return false;
    }
  };

  async function readMain(): Promise<Read> {
    const main = (await repoGit("rev-parse", "--verify", `refs/heads/${BRANCH}^{commit}`)).trim();
    let ready: string | null = null;
    for (const commit of readdirSync(builds)) {
      if (commit === build.commit || !built(commit) || failed(commit)) continue;
      // Past the installed commit and still on main: main rewound leaves a build behind.
      if ((await descends(build.commit, commit)) && (await descends(commit, main))) ready = commit;
    }
    const target = ready ?? main;
    const behind =
      target === build.commit
        ? 0
        : Number((await repoGit("rev-list", "--count", `${build.commit}..${target}`)).trim());
    return { main, ready, behind };
  }

  /** Main as it reads now, kept for the status; undefined when it cannot be read. */
  async function readNow(): Promise<Read | undefined> {
    try {
      const fresh = await readMain();
      read = fresh;
      checkedAt = now();
      checkFailed = false;
      return fresh;
    } catch {
      checkFailed = true;
      return undefined;
    }
  }

  /** A read that fails leaves the last one standing. */
  async function refresh(): Promise<Read | undefined> {
    return (await readNow()) ?? read;
  }

  /**
   * Whether main is past the installed commit with no build of it, made or
   * refused. Never while a build installs: a copy opened then runs from a
   * bundle in the builds folder, which a new build would delete.
   */
  async function due(main: string): Promise<boolean> {
    return (
      !installRunning() &&
      main !== build.commit &&
      !built(main) &&
      !failed(main) &&
      (await descends(build.commit, main))
    );
  }

  function stopBuild(): void {
    const running = building;
    if (!running?.child?.pid) return;
    try {
      // The whole group: the script's packaging children too.
      process.kill(-running.child.pid, "SIGTERM");
    } catch {
      // Already ended.
    }
  }

  /** Builds one commit with that commit's own script, whatever the checkout holds now. */
  async function make(commit: string): Promise<void> {
    const own: NonNullable<typeof building> = { commit };
    building = own;
    const dir = dirOf(commit);
    const script = join(dir, "go-live.sh");
    let log: number | undefined;
    try {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      writeFileSync(script, await repoGit("show", `${commit}:fork/go-live.sh`));
      log = openSync(join(dir, "build.log"), "w");
      const child = spawn(
        "bash",
        [script, "--build-only", "--repo", build.repo, "--ref", commit, "--into", dir],
        {
          detached: true,
          stdio: ["ignore", log, log],
          env: hostEnv({
            FORK_INSTALL_PATH: build.installPath,
            FORK_BUILD_PROGRESS: join(dir, PROGRESS_FILE),
          }),
        },
      );
      own.child = child;
      const code = await new Promise<number | null>((resolve) => {
        child.once("error", () => resolve(null));
        child.once("exit", resolve);
      });
      if (code !== 0 || !existsSync(join(dir, "Infinitary.app")))
        throw new Error(`the build ended with ${code}`);
      writeFileSync(join(dir, "built"), "");
      // Only the newest build is kept.
      for (const other of readdirSync(builds))
        if (other !== commit && /^[0-9a-f]{40}$/.test(other))
          rmSync(dirOf(other), { recursive: true, force: true });
      problem = undefined;
      options.notify?.(m.updateForkReady({ commit: short(commit) }));
    } catch (error) {
      console.warn(`[update] could not build ${commit}:`, error);
      // Gone when an install stopped the build: that is not the commit's failure.
      if (!installing && existsSync(dir)) {
        writeFileSync(join(dir, "failed"), "");
        problem = m.updateForkBuildFailed({ commit: short(commit), log: join(dir, "build.log") });
      }
    } finally {
      if (log !== undefined) closeSync(log);
    }
    // Read again before it stops saying it builds, so no status between says main is unbuilt.
    await refresh();
    building = undefined;
  }

  function handOver(commit: string): void {
    const log = openSync(join(builds, "install.log"), "w");
    const child = spawn(
      "bash",
      [join(dirOf(commit), "go-live.sh"), "--self-update", dirOf(commit)],
      {
        // Outlives this program, which it stops.
        detached: true,
        stdio: ["ignore", log, log],
        env: hostEnv({ FORK_INSTALL_PATH: build.installPath, FORK_DATA_DIR: options.dataDir }),
      },
    );
    closeSync(log);
    // Heard only when the script gave up while this program still runs.
    const gaveUp = () => {
      installing = false;
      problem = m.updateForkNotInstalled({ commit: short(commit) });
      if (existsSync(dirOf(commit))) writeFileSync(join(dirOf(commit), "failed"), "");
      // Not offered until the next read, which skips the marked build.
      if (read) read = { ...read, ready: null };
      saving.release();
    };
    child.once("error", gaveUp);
    child.once("exit", gaveUp);
    child.unref();
  }

  async function install(): Promise<UpdateInstallResult> {
    if (installing || installRunning())
      return { ok: false, problem: m.updateSourceAlreadyUpdating() };
    installing = true;
    // Never the last read's build: main may have moved off it, or gone, since.
    const fresh = await readNow();
    if (!fresh) {
      installing = false;
      return { ok: false, problem: UPDATE_PROBLEMS.checkFailed };
    }
    const { ready } = fresh;
    if (!ready) {
      installing = false;
      return { ok: false, problem: m.updateSourceNothingToTake() };
    }
    problem = undefined;
    if (!(await saving.save())) {
      installing = false;
      return { ok: false, later: true, problem: UPDATE_LATER };
    }
    // The save can take minutes, in which main may move back past the build or
    // a newer build may replace it; a read that fails confirms nothing.
    if ((await readNow())?.ready !== ready) {
      installing = false;
      saving.release();
      return { ok: false, problem: m.updateForkNotInstalled({ commit: short(ready) }) };
    }
    stopBuild();
    try {
      rmSync(join(builds, "last.json"), { force: true });
      handOver(ready);
    } catch (error) {
      console.warn("[update] could not hand the update over:", error);
      installing = false;
      saving.release();
      return { ok: false, problem: m.updateSourceNotAsked() };
    }
    return { ok: true };
  }

  /** The step the running build says it is at, and how far that is, out of 100. */
  function buildProgress(commit: string): { notice: string; percent: number } {
    const words = { commit: short(commit), branch: BRANCH };
    try {
      const progress = progressSchema.parse(
        JSON.parse(readFileSync(join(dirOf(commit), PROGRESS_FILE), "utf8")),
      );
      const said = STEP_WORDS[progress.step];
      return {
        notice: said ? said(words) : m.updateForkBuilding(words),
        percent: Math.round((progress.done / progress.of) * 100),
      };
    } catch {
      // Before the script's first step, or from a script that names none.
      return { notice: m.updateForkBuilding(words), percent: 0 };
    }
  }

  function status(): UpdateStatus {
    const base: UpdateStatus = {
      currentVersion: options.currentVersion,
      channel: options.channel(),
      latestVersion: null,
      updateAvailable: false,
      releaseUrl: null,
      upgradeCommand: "",
      ...(checkedAt !== undefined ? { checkedAt } : {}),
      ...(installing ? { phase: "installing" as const } : {}),
      ...(problem ? { problem } : {}),
    };
    // A failed read still follows main, as upstream's source copy does: with
    // `source` the Version row's way on is Try again, never a releases page this
    // build has none of. Its count is the last read's, or 0 before one; the
    // status offers nothing either way.
    if (checkFailed)
      return {
        ...base,
        source: { branch: BRANCH, behind: read?.behind ?? 0 },
        phase: "error",
        problem: UPDATE_PROBLEMS.checkFailed,
      };
    if (!read) return base;
    const source = { branch: BRANCH, behind: read.behind };
    const offer = read.ready
      ? {
          latestVersion: short(read.ready),
          updateAvailable: true,
          install: { asksPassword: false, restarts: true },
        }
      : {};
    // A pressed build is the check still under way; an older ready build stays offered.
    if (building && !installing)
      return { ...base, ...offer, source, phase: "checking", ...buildProgress(building.commit) };
    if (read.ready) return { ...base, ...offer, source };
    if (read.main === build.commit)
      return { ...base, source, notice: m.updateSourceUpToDate({ branch: BRANCH }) };
    return {
      ...base,
      source,
      notice: `${m.updateSourceAvailable({ branch: BRANCH, count: read.behind, commit: short(read.main) })} ${m.updateForkPressToBuild()}`,
    };
  }

  return {
    getStatus: async () => {
      if (!read || now() - (checkedAt ?? 0) >= (options.everyMs ?? EVERY_MS)) await refresh();
      return withUpdateWork(status(), saving);
    },
    checkNow: async () => {
      const state = await refresh();
      if (state) {
        // A press asks again for a build or an install that failed.
        rmSync(join(dirOf(state.main), "failed"), { force: true });
        rmSync(join(builds, "last.json"), { force: true });
        problem = undefined;
        const next = await refresh();
        // Asked again after the await too: a second press may have started it meanwhile.
        if (next && !building && !installing && (await due(next.main)) && !building && !installing)
          void make(next.main);
      }
      return withUpdateWork(status(), saving);
    },
    openReleasePage: async () => {},
    install,
    later: async () => {
      if (saving.later()) installing = false;
      return withUpdateWork(status(), saving);
    },
    dispose: stopBuild,
  };
}
