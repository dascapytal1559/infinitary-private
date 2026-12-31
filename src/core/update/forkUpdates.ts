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
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { AppFollowResult } from "@shared/appFollow";
import { settingFrom } from "@shared/envSettings";
import * as m from "@shared/i18n/messages.generated";
import type {
  ForkUpdate,
  UpdateChannel,
  UpdateInstallOptions,
  UpdateInstallResult,
  UpdateStatus,
} from "@shared/update";
import { UPDATE_LATER, UPDATE_PROBLEMS } from "@shared/updateWords";
import { z } from "zod";
import { holderAlive } from "../helper/lock";
import type { HostAppInfo } from "../host";
import { hostEnv } from "../hostEnv";
import { git } from "../workspace/git";
import {
  createRestartToLatest,
  type RestartToLatestOptions,
  type RestartWork,
} from "./restartToLatest";
import type { InstalledUpdateChecker } from "./updateChecker";
import { type UpdateSaving, withUpdateWork } from "./updateWork";

/**
 * The fork's own update mode (FORK.md, "Updating itself"): a build
 * `fork/go-live.sh` installed follows `main` of the checkout it was built
 * from. Main past the installed commit is offered at once, and only Build
 * main (`install({ build: true })`), or a paired view's one confirmation of
 * Restart to latest (./restartToLatest.ts), builds it, with that commit's own go-live
 * script, into a folder beside the data folder, saying which step the build
 * is at; then it offers Restart, which alone installs it, saving running work
 * first as an installed update does. The script stops the app, keeps a copy,
 * swaps the build in, starts it again and goes back when it does not start.
 *
 * A window that controls another computer also follows that computer's
 * version as upstream's copies do (./appFollowsHome.ts): `follow` builds a
 * main that carries that version and `installFollowed` swaps it in, with no
 * press here.
 *
 * Check for updates only reads main and upstream again. The status carries a
 * `fork` timeline of the running build, the kept build, main and upstream's
 * main.
 */

const FILE = "fork-build.json";
const BRANCH = "main";
/** How long a read of main stands before a status reads it again. */
const EVERY_MS = 30_000;
/** Holds the process id of the go-live script while it installs a build. */
const INSTALLING_FILE = "installing";
/** In a build's folder: the step its go-live script is at (`FORK_BUILD_PROGRESS`). */
const PROGRESS_FILE = "progress";
/** In the builds folder: the build record of a first mate moved here, with this Mac's paths (`startMovedHome`). */
const MOVED_FILE = "moved.json";
/** The checkout's remote of the project this fork departs from, and how often its main is fetched. */
const UPSTREAM = "upstream";
/** The checkout's remote the fork's own main is pushed to, so a merge made on another computer is there. */
const ORIGIN = "origin";
const UPSTREAM_EVERY_MS = 4 * 60 * 60 * 1000;
/** How many commits each folded list of the timeline holds. */
const LIST_LENGTH = 5;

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

/** Where the app at `path` keeps `fork-build.json`. */
// i18n-exempt: a folder's name inside the app bundle
const resourcesOf = (path: string) => join(path, "Contents", "Resources");

/** The builds folder, which stays with its computer: a move carries only the data folder. */
const buildsOf = (dataDir: string) => `${dataDir}.fork-builds`;

/**
 * The build record the copy at `resourcesDir` updates by, or null: what a
 * first mate's move here noted for this very build, else what `go-live.sh`
 * wrote into the bundle. A copy run from anywhere but its record's install
 * place, such as one `--build-only` kept, never updates itself.
 */
export function readForkBuild(resourcesDir: string, dataDir: string): ForkBuild | null {
  const sealed = forkBuildIn(resourcesDir);
  if (!sealed) return null;
  // The note comes first: a first mate that moved back runs from the place its bundle names, whose
  // checkout there no longer gets the merges. A later build seals its own paths, so the note ends.
  const moved = readKept(forkBuildSchema, join(buildsOf(dataDir), MOVED_FILE));
  const here = [moved?.commit === sealed.commit ? moved : null, sealed];
  return here.find((build) => build && resourcesDir === resourcesOf(build.installPath)) ?? null;
}

/**
 * Starts a first mate moved here with `start`, noting for its updater first
 * what the move changes of the build it starts from, whose program is
 * `executable`: where that copy is, and which of the project folders that
 * `landed` here is the build's checkout, the one whose main holds its commit.
 * The bundle keeps the paths of the Mac it was built on, since its signature
 * seals `fork-build.json`.
 */
export async function startMovedHome(
  moved: {
    executable: string;
    dataDir: string;
    landed: readonly string[];
    log: (line: string) => void;
  },
  start: () => Promise<boolean>,
): Promise<boolean> {
  const note = join(buildsOf(moved.dataDir), MOVED_FILE);
  await noteCheckout(note, moved).catch((caught: unknown) => {
    // A move is worth more than its updates: the first mate then says it cannot update.
    // i18n-exempt: a line of the work log, never shown
    moved.log(`could not note the moved checkout: ${String(caught)}`);
  });
  let started = false;
  try {
    started = await start();
  } finally {
    // The move is then undone and its project folders deleted, the noted one among them.
    if (!started) await rm(note, { force: true });
  }
  return started;
}

async function noteCheckout(
  note: string,
  { executable, landed }: { executable: string; landed: readonly string[] },
): Promise<void> {
  // An earlier move's note names a folder this first mate no longer merges into.
  await rm(note, { force: true });
  const installPath = dirname(dirname(dirname(executable)));
  const build = forkBuildIn(resourcesOf(installPath));
  if (!build) return;
  for (const repo of landed)
    if (await mainHolds(repo, build.commit)) {
      await mkdir(dirname(note), { recursive: true });
      await writeFile(note, `${JSON.stringify({ commit: build.commit, repo, installPath })}\n`);
      return;
    }
}

const mainHolds = (repo: string, commit: string): Promise<boolean> =>
  git(repo, ["merge-base", "--is-ancestor", commit, `refs/heads/${BRANCH}`]).then(
    () => true,
    () => false,
  );

/**
 * The bundle folder whose build the app's updater reads. A run that is not
 * the packaged app may stand one in.
 */
export function forkResourcesOf(
  app: Pick<HostAppInfo, "packaged"> & Partial<Pick<HostAppInfo, "resourcesDir">>,
  env: NodeJS.ProcessEnv,
): string | undefined {
  return (!app.packaged && settingFrom(env, "UPDATE_FORK_RESOURCES")?.trim()) || app.resourcesDir;
}

/**
 * Tells the go-live script that installed this build that it started. Without
 * it the script puts the old app and the record back; with it the script is
 * done, and a failure after it is never undone. So the app calls this once,
 * past the last early exit of its start, and only in the program that runs the
 * crew or in a window with no first mate of its own computer behind it.
 */
export async function noteForkStarted(
  app: Pick<HostAppInfo, "packaged" | "resourcesDir" | "userDataDir">,
): Promise<void> {
  const resources = forkResourcesOf(app, process.env);
  const build = resources ? readForkBuild(resources, app.userDataDir) : null;
  if (!build) return;
  const builds = buildsOf(app.userDataDir);
  await mkdir(builds, { recursive: true });
  await writeFile(join(builds, "running.json"), `${JSON.stringify({ commit: build.commit })}\n`);
}

/** Where the fork build at `resourcesDir` was built to install, or null for any other app. */
export function forkInstallPath(resourcesDir: string): string | null {
  return forkBuildIn(resourcesDir)?.installPath ?? null;
}

/**
 * Whether the bundle at `resourcesDir` is a build of this fork, wherever it
 * runs: its version names upstream's release, but its code and signature are
 * not that release's (FORK.md, "Other Macs get the fork's own build").
 */
export function isForkBuild(resourcesDir: string): boolean {
  return forkBuildIn(resourcesDir) !== null;
}

/** The commit the bundle at `app` was built from, or null for any other app: builds of the fork share a version. */
export function forkCommitOf(app: string): string | null {
  return forkBuildIn(resourcesOf(app))?.commit ?? null;
}

/**
 * What a build of the fork says of itself to the computers it updates
 * (FORK.md, "Work computers follow the home's commit"): its release's commit,
 * which the source index its work computers read names too, wherever it
 * runs, and the checkout it was made from; null for any other app.
 */
export function forkHomeBuild(
  resourcesDir: string,
  dataDir: string,
): { build: { commit: string }; checkout: string } | null {
  const build = readForkBuild(resourcesDir, dataDir) ?? forkBuildIn(resourcesDir);
  return build ? { build: { commit: build.commit }, checkout: build.repo } : null;
}

function forkBuildIn(resourcesDir: string): ForkBuild | null {
  return readKept(forkBuildSchema, join(resourcesDir, FILE));
}

/** What the JSON file at `path` holds, or null when it is missing or not of that shape. */
function readKept<T>(schema: z.ZodType<T>, path: string): T | null {
  try {
    return schema.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return null;
  }
}

export type ForkUpdateOptions = {
  build: ForkBuild;
  currentVersion: string;
  /** The data folder; builds are kept in `<dataDir>.fork-builds` beside it. */
  dataDir: string;
  channel: () => UpdateChannel;
  /** Saves the crew's work before the copy is replaced (`createUpdateSaving`). */
  saving: UpdateSaving;
  /**
   * The work here a restart would end, in the program that runs the crew:
   * with it, a paired view may confirm Restart to latest.
   */
  restartWork?: RestartWork;
  /** Says a build is ready, where this computer can. */
  notify?: (words: string) => void;
  everyMs?: number;
  /** Tests shorten a restart's waits, which a person would not sit through. */
  restartTiming?: Pick<RestartToLatestOptions, "tickMs" | "limits">;
  now?: () => number;
};

export type ForkUpdateChecker = InstalledUpdateChecker & { dispose: () => void };

type Read = {
  main: string;
  ready: string | null;
  /** Commits the offered target (the kept build, else main) has past the installed one. */
  behind: number;
  /** Main descends from the installed commit and is not it. */
  mainAhead: boolean;
  fork: Omit<ForkUpdate, "building" | "failed">;
};

/** Commits of a list, newest first: short id and subject, no merges. */
const LOG_FORMAT = "%H%x1f%s";

const short = (commit: string) => commit.slice(0, 7);

type ForkPoint = { commit: string; at?: number; tag?: string };

/** A release tag the timeline shows in place of a commit: stable only, never an alpha. */
const STABLE_TAG = /^v\d+\.\d+\.\d+$/;
/** Orders stable tags by version; the parts stay far below 1000. */
const versionOf = (tag: string) => {
  const [major = 0, minor = 0, patch = 0] = tag.slice(1).split(".").map(Number);
  return (major * 1000 + minor) * 1000 + patch;
};

export function createForkUpdateChecker(options: ForkUpdateOptions): ForkUpdateChecker {
  const { build, saving } = options;
  const now = options.now ?? Date.now;
  const builds = buildsOf(options.dataDir);
  const dirOf = (commit: string) => join(builds, commit);
  const failed = (commit: string) => existsSync(join(dirOf(commit), "failed"));
  /** Keeps that a build failed; false once its folder is gone. */
  const markFailed = (commit: string): boolean => {
    if (!existsSync(dirOf(commit))) return false;
    writeFileSync(join(dirOf(commit), "failed"), "");
    return true;
  };
  // A roll back moves the app out of its build, which is then to be made again.
  const built = (commit: string) =>
    existsSync(join(dirOf(commit), "built")) && existsSync(join(dirOf(commit), "Infinitary.app"));

  let read: Read | undefined;
  let checkedAt: number | undefined;
  let upstreamTriedAt: number | undefined;
  let checkFailed = false;
  // Set before the script starts, so a status read right after the press says it builds.
  let building:
    | { commit: string; child?: ChildProcess; over: Promise<void>; cancelled?: true }
    | undefined;
  let installing = false;
  // Install rereads main before it saves work, while the update has not started:
  // no status says installing yet, which the window draws as past stopping.
  let confirming = false;
  let problem: string | undefined;

  mkdirSync(builds, { recursive: true });
  const last = readKept(lastSchema, join(builds, "last.json"));
  if (last && last.outcome !== "installed" && last.commit !== build.commit) {
    problem =
      last.outcome === "rolled-back"
        ? m.updateForkRolledBack({ commit: short(last.commit) })
        : m.updateForkNotInstalled({ commit: short(last.commit) });
    // Not tried again by itself; Build main asks for it once more.
    markFailed(last.commit);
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

  async function commitAt(commit: string): Promise<number | undefined> {
    try {
      const seconds = Number((await repoGit("show", "-s", "--format=%ct", commit)).trim());
      return Number.isFinite(seconds) ? seconds * 1000 : undefined;
    } catch {
      return undefined;
    }
  }

  async function listOf(range: string): Promise<{ commit: string; subject: string }[]> {
    const log = await repoGit(
      "log",
      "--no-merges",
      `-n${LIST_LENGTH}`,
      `--format=${LOG_FORMAT}`,
      range,
    );
    return log
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [sha = "", subject = ""] = line.split("\u001f");
        return { commit: short(sha), subject };
      });
  }

  const count = async (range: string) =>
    Number((await repoGit("rev-list", "--count", range)).trim());

  /** Upstream's main as last fetched, against main; null before a fetch has answered. */
  async function readUpstream(main: string): Promise<ForkUpdate["upstream"]> {
    try {
      const commit = (
        await repoGit("rev-parse", "--verify", `refs/remotes/${UPSTREAM}/${BRANCH}^{commit}`)
      ).trim();
      const baseCommit = await readMergeBase(main, commit);
      const base = baseCommit ? await pointOf(baseCommit) : undefined;
      const synced = baseCommit ? await readSynced(main, baseCommit) : undefined;
      return {
        ...(await pointOf(commit)),
        notInMain: await count(`${main}..${commit}`),
        commits: await listOf(`${main}..${commit}`),
        ...(base ? { base } : {}),
        ...(synced ? { synced } : {}),
      };
    } catch {
      return null;
    }
  }

  async function readMergeBase(a: string, b: string): Promise<string | undefined> {
    try {
      return (await repoGit("merge-base", a, b)).trim() || undefined;
    } catch {
      return undefined;
    }
  }

  async function atField(commit: string): Promise<{ at?: number }> {
    const at = await commitAt(commit);
    return at === undefined ? {} : { at };
  }

  /** The stable release tag (`vX.Y.Z`) this exact commit carries, newest version when it carries several. */
  async function tagField(commit: string): Promise<{ tag?: string }> {
    try {
      const tags = (await repoGit("tag", "--points-at", commit))
        .split("\n")
        .filter((tag) => STABLE_TAG.test(tag))
        .sort((a, b) => versionOf(a) - versionOf(b));
      const tag = tags.at(-1);
      return tag === undefined ? {} : { tag };
    } catch {
      return {};
    }
  }

  async function pointOf(commit: string): Promise<ForkPoint> {
    return { commit: short(commit), ...(await atField(commit)), ...(await tagField(commit)) };
  }

  /**
   * The merge of upstream into main that the running build lacks, as where
   * main had left upstream before it. Walks from the merge base of main and
   * upstream rather than upstream's tip so the merge still shows after
   * upstream moves on, in topological order so an older side-branch commit
   * cannot sort before it; a fast-forward carries none.
   */
  async function readSynced(main: string, base: string) {
    try {
      if (await descends(base, build.commit)) return undefined;
      const [first] = (
        await repoGit(
          "rev-list",
          "--ancestry-path",
          "--topo-order",
          "--reverse",
          `${base}..${main}`,
        )
      )
        .split("\n")
        .filter(Boolean);
      if (!first) return undefined;
      const parents = (await repoGit("rev-list", "--parents", "-n1", first)).trim().split(" ");
      const [, forkSide, upstreamSide] = parents;
      if (parents.length !== 3 || !forkSide || upstreamSide !== base) return undefined;
      const from = await readMergeBase(forkSide, base);
      return from ? { from: await pointOf(from) } : undefined;
    } catch {
      return undefined;
    }
  }

  /** Fetches a remote's main, and the tags it reaches, with no password prompt. */
  async function fetchMain(remote: string): Promise<void> {
    try {
      await git(
        build.repo,
        ["fetch", "--quiet", remote, `+refs/heads/${BRANCH}:refs/remotes/${remote}/${BRANCH}`],
        { env: { GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "true" }, timeoutMs: 20_000 },
      );
    } catch {
      // Offline or no such remote: the last reading stays.
    }
  }

  /** Upstream is information only: nothing merges it. */
  async function fetchUpstream(): Promise<void> {
    upstreamTriedAt = now();
    await fetchMain(UPSTREAM);
  }

  /** The version `go-live.sh` would stamp on a build of this commit. */
  async function versionAt(commit: string): Promise<string | undefined> {
    try {
      const tag = await repoGit(
        "describe",
        "--tags",
        "--abbrev=0",
        "--match",
        "v[0-9]*",
        "--exclude",
        "v*-*",
        commit,
      );
      return tag.trim().slice(1);
    } catch {
      return undefined;
    }
  }

  /**
   * The newest main, the checkout's own or origin's, that is past this build
   * and carries `version`. Upstream's fetch brings the release tags that name it.
   */
  async function commitFor(version: string): Promise<string | undefined> {
    await fetchMain(ORIGIN);
    await fetchUpstream();
    let found: string | undefined;
    for (const ref of [`refs/heads/${BRANCH}`, `refs/remotes/${ORIGIN}/${BRANCH}`]) {
      let tip: string;
      try {
        tip = (await repoGit("rev-parse", "--verify", `${ref}^{commit}`)).trim();
      } catch {
        continue;
      }
      if (tip === build.commit || (await versionAt(tip)) !== version) continue;
      if (await descends(found ?? build.commit, tip)) found = tip;
    }
    return found;
  }

  async function readMain(): Promise<Read> {
    const main = (await repoGit("rev-parse", "--verify", `refs/heads/${BRANCH}^{commit}`)).trim();
    let ready: string | null = null;
    for (const commit of readdirSync(builds)) {
      if (commit === build.commit || !built(commit) || failed(commit)) continue;
      // Past the installed commit and still on main: main rewound leaves a build behind.
      if ((await descends(build.commit, commit)) && (await descends(commit, main))) ready = commit;
    }
    const mainAhead = main !== build.commit && (await descends(build.commit, main));
    const target = ready ?? main;
    const behind = target === build.commit ? 0 : await count(`${build.commit}..${target}`);
    return {
      main,
      ready,
      behind,
      mainAhead,
      fork: {
        running: await pointOf(build.commit),
        main: await pointOf(main),
        built: ready ? await pointOf(ready) : null,
        behind: mainAhead ? await count(`${build.commit}..${main}`) : 0,
        unbuilt: !mainAhead
          ? 0
          : ready
            ? await count(`${ready}..${main}`)
            : await count(`${build.commit}..${main}`),
        newOnMain: mainAhead ? await listOf(`${build.commit}..${main}`) : [],
        builtCommits: ready ? await listOf(`${build.commit}..${ready}`) : [],
        unbuiltCommits: !mainAhead ? [] : await listOf(`${ready ?? build.commit}..${main}`),
        upstream: await readUpstream(main),
      },
    };
  }

  /** Main as it reads now, kept for the status; undefined when it cannot be read. */
  async function readNow(): Promise<Read | undefined> {
    let fresh: Read;
    try {
      fresh = await readMain();
    } catch {
      checkFailed = true;
      return undefined;
    }
    read = fresh;
    checkedAt = now();
    checkFailed = false;
    if (!fresh.mainAhead) forgetFailure();
    return fresh;
  }

  /**
   * Main no longer past the running build offers neither Build main nor
   * Restart, so a failed build or install has nothing left to try again: its
   * warning goes, and so does the record that raises it at each launch.
   */
  function forgetFailure(): void {
    problem = undefined;
    rmSync(join(builds, "last.json"), { force: true });
  }

  /**
   * The read as `readMain` gives it once its ready build stopped being one,
   * worked out from what it holds: a ready build is past the installed commit
   * and on main, so main was ahead and every commit past the installed one is
   * unbuilt again.
   */
  function withoutReady(was: Read): Read {
    return {
      ...was,
      ready: null,
      behind: was.fork.behind,
      fork: {
        ...was.fork,
        built: null,
        builtCommits: [],
        unbuilt: was.fork.behind,
        unbuiltCommits: was.fork.newOnMain,
      },
    };
  }

  /** A read that fails leaves the last one standing. */
  async function refresh(): Promise<Read | undefined> {
    return (await readNow()) ?? read;
  }

  /**
   * Whether main is past the installed commit with no good build of it: none,
   * or one that failed or was rolled back. Never while a build installs: a
   * copy opened then runs from a bundle in the builds folder, which a new
   * build would delete.
   */
  async function due(main: string): Promise<boolean> {
    return (
      !installRunning() &&
      main !== build.commit &&
      (!built(main) || failed(main)) &&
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

  /**
   * Builds one commit with that commit's own script, whatever the checkout
   * holds now. `quiet` for a build nobody has to press Restart for.
   */
  function make(commit: string, quiet = false): Promise<void> {
    const own: NonNullable<typeof building> = { commit, over: Promise.resolve() };
    building = own;
    own.over = runBuild(own, quiet);
    return own.over;
  }

  async function runBuild(own: NonNullable<typeof building>, quiet: boolean): Promise<void> {
    const { commit } = own;
    const dir = dirOf(commit);
    const script = join(dir, "go-live.sh");
    let log: number | undefined;
    try {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      writeFileSync(script, await repoGit("show", `${commit}:fork/go-live.sh`));
      if (own.cancelled) throw new Error("the build was cancelled before it began");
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
      if (own.cancelled || code !== 0 || !existsSync(join(dir, "Infinitary.app")))
        throw new Error(`the build ended with ${code}`);
      writeFileSync(join(dir, "built"), "");
      // Only the newest build is kept.
      for (const other of readdirSync(builds))
        if (other !== commit && /^[0-9a-f]{40}$/.test(other))
          rmSync(dirOf(other), { recursive: true, force: true });
      problem = undefined;
      if (!quiet) options.notify?.(m.updateForkReady({ commit: short(commit) }));
    } catch (error) {
      console.warn(`[update] could not build ${commit}:`, error);
      // Gone when an install stopped the build: that is not the commit's failure.
      if (own.cancelled) await rm(dir, { recursive: true, force: true, maxRetries: 3 });
      else if (!installing && markFailed(commit)) {
        problem = m.updateForkBuildFailed({ commit: short(commit), log: join(dir, "build.log") });
      }
    } finally {
      if (log !== undefined) closeSync(log);
    }
    // Read again before it stops saying it builds, so no status between says main is unbuilt.
    await refresh();
    building = undefined;
  }

  /** Hands a build to its script; resolves only if the script gives up while this program runs. */
  function handOver(commit: string): Promise<void> {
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
    let ended = () => {};
    const over = new Promise<void>((resolve) => {
      ended = resolve;
    });
    // Heard only when the script gave up while this program still runs.
    const gaveUp = () => {
      ended();
      installing = false;
      problem = m.updateForkNotInstalled({ commit: short(commit) });
      markFailed(commit);
      // Dropped from the last read at once, as the next read skips the marked
      // build, so no status meanwhile offers Restart to it.
      if (read?.ready === commit) read = withoutReady(read);
      saving.release();
    };
    child.once("error", gaveUp);
    child.once("exit", gaveUp);
    child.unref();
    return over;
  }

  /** Hands over with the last install's outcome cleared, so only this one is read. */
  function handOverAfresh(commit: string): Promise<void> {
    rmSync(join(builds, "last.json"), { force: true });
    return handOver(commit);
  }

  /** Build main: starts the build of its newest commit, which the status then reports. */
  async function buildMain(): Promise<UpdateInstallResult> {
    // A cancelled build still ending is no build under way: this press starts one after it.
    if (building?.cancelled) await building.over;
    if (building || installing || installRunning()) return { ok: true };
    const fresh = await readNow();
    if (!fresh) return { ok: false, problem: UPDATE_PROBLEMS.checkFailed };
    // Asked again after the read too: a second press may have started it meanwhile.
    if (building || installing || !(await due(fresh.main)))
      return building ? { ok: true } : { ok: false, problem: m.updateSourceNothingToTake() };
    if (building || installing) return { ok: true };
    // A press asks again for a build that failed; making it clears that build's folder.
    forgetFailure();
    void make(fresh.main);
    return { ok: true };
  }

  async function install(asked?: UpdateInstallOptions): Promise<UpdateInstallResult> {
    if (asked?.build) return buildMain();
    if (installing || installRunning())
      return { ok: false, problem: m.updateSourceAlreadyUpdating() };
    installing = true;
    // Never the last read's build: main may have moved off it, or gone, since.
    confirming = true;
    const fresh = await readNow();
    confirming = false;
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
    for (;;) {
      // The save can take minutes, in which main may move back past the build or
      // a newer build may replace it; a read that fails confirms nothing.
      if ((await readNow())?.ready !== ready) {
        installing = false;
        saving.release();
        return { ok: false, problem: m.updateForkNotInstalled({ commit: short(ready) }) };
      }
      // Words begun since the save would be lost when the build is handed over,
      // and waiting for them gives main time to move again.
      if (!saving.wordsLeft()) break;
      if (!(await saving.stillSaved())) {
        installing = false;
        return { ok: false, later: true, problem: UPDATE_LATER };
      }
    }
    stopBuild();
    try {
      void handOverAfresh(ready);
    } catch (error) {
      console.warn("[update] could not hand the update over:", error);
      installing = false;
      saving.release();
      return { ok: false, problem: m.updateSourceNotAsked() };
    }
    return { ok: true };
  }

  const readTip = async (): Promise<string | null> => {
    try {
      return (await repoGit("rev-parse", "--verify", `refs/heads/${BRANCH}^{commit}`)).trim();
    } catch {
      return null;
    }
  };

  const restart = options.restartWork
    ? createRestartToLatest({
        saving,
        work: options.restartWork,
        file: join(builds, "restart.json"),
        now,
        ...(options.restartTiming ?? {}),
        port: {
          running: build.commit,
          readMain: readTip,
          carries: (commit) => descends(build.commit, commit),
          built: (commit) => built(commit) && !failed(commit),
          otherUpdate: (commit) =>
            installing ||
            installRunning() ||
            (building !== undefined && !building.cancelled && building.commit !== commit),
          build: (commit, wanted) => {
            // A cancelled build still ending holds its folder until it is gone.
            const ending = building?.cancelled ? building.over : undefined;
            if (building && !ending) return { joined: true, over: building.over };
            // As a press of Build main: asked again, a failed build starts afresh.
            forgetFailure();
            const start = () => (wanted() ? make(commit, true) : undefined);
            return { joined: false, over: ending ? ending.then(start) : make(commit, true) };
          },
          cancelBuild: (commit) => {
            if (building?.commit !== commit) return;
            building.cancelled = true;
            stopBuild();
          },
          percent: (commit) => buildProgress(commit).percent,
          claim: () => {
            installing = true;
          },
          letGo: () => {
            installing = false;
          },
          handOver: handOverAfresh,
          installRunning,
          ended: (commit) => (last?.commit === commit ? last.outcome : null),
        },
      })
    : undefined;

  /** The build `follow` got ready for the version it was asked. */
  let followed: { version: string; commit: string } | undefined;

  async function follow(version: string): Promise<AppFollowResult> {
    const busy = () => building !== undefined || installing || installRunning();
    if (busy()) return { ok: false, failed: m.updateAlreadyInstalling() };
    const commit = await commitFor(version);
    if (!commit) return { ok: false, failed: m.updateForkNoVersion({ version, repo: build.repo }) };
    if (busy()) return { ok: false, failed: m.updateAlreadyInstalling() };
    // A build that failed, or that the script went back from, waits for Build
    // main or a newer commit: tried by itself, a roll back would repeat at
    // every start of the app it restored.
    if (!failed(commit) && !built(commit)) await make(commit, true);
    if (failed(commit) || !built(commit))
      return { ok: false, failed: m.updateForkNotInstalled({ commit: short(commit) }) };
    followed = { version, commit };
    return { ok: true };
  }

  async function installFollowed(
    version: string,
    stillWanted: () => boolean,
  ): Promise<UpdateInstallResult> {
    const wanted = followed;
    if (wanted?.version !== version) return { ok: false, problem: m.updateNotFollowed() };
    if (installing || installRunning()) return { ok: false, problem: m.updateAlreadyInstalling() };
    installing = true;
    const saved = await saving.save({ followed: true });
    if (!saved || !stillWanted()) {
      installing = false;
      if (saved) saving.release();
      return { ok: false, later: true, problem: UPDATE_LATER };
    }
    const { commit } = wanted;
    const problemSaid = m.updateForkNotInstalled({ commit: short(commit) });
    try {
      if (!built(commit) || failed(commit)) throw new Error("the build is gone");
      stopBuild();
      // The script stops this program, so an answer past here means it did not.
      await handOverAfresh(commit);
    } catch (error) {
      console.warn("[update] could not hand the update over:", error);
      installing = false;
      saving.release();
    }
    return { ok: false, problem: problemSaid };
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
      ...(installing && !confirming ? { phase: "installing" as const } : {}),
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
    // A read that already holds the build as ready ends it here: another
    // status read can see the finished build while make() still awaits its
    // own closing read, and one status never offers the build and says it runs.
    const runs =
      building !== undefined &&
      !building.cancelled &&
      !installing &&
      read.ready !== building.commit;
    const forkPart: ForkUpdate = {
      ...read.fork,
      building: runs,
      ...(runs && building ? { buildingCommit: short(building.commit) } : {}),
      failed: read.mainAhead && failed(read.main),
    };
    // The window's notice names who asked, and offers Cancel restart while it can still stop.
    const asked = restart?.underWay();
    const askedPart = asked
      ? {
          askedFrom: asked.from,
          ...(asked.waitingFor
            ? { work: { state: "saving" as const, tasks: asked.waitingFor } }
            : {}),
        }
      : {};
    // Main past the installed commit is offered at once, built or not; only
    // a ready build can be installed.
    const target = read.ready ?? (read.mainAhead ? read.main : null);
    const offer = target
      ? {
          latestVersion: short(target),
          updateAvailable: true,
          ...(read.ready ? { install: { asksPassword: false, restarts: true } } : {}),
        }
      : {};
    const withFork = { ...base, ...askedPart, ...offer, source, fork: forkPart };
    // A pressed build is the check still under way; an older ready build stays offered.
    if (runs && building)
      return { ...withFork, phase: "checking", ...buildProgress(building.commit) };
    if (target) return withFork;
    return { ...withFork, notice: m.updateSourceUpToDate({ branch: BRANCH }) };
  }

  return {
    // A source build follows no release channel, so there is no release to tell the first mate of.
    known: () => ({ channel: options.channel(), offered: null }),
    getStatus: async () => {
      const fetching =
        upstreamTriedAt === undefined || now() - upstreamTriedAt >= UPSTREAM_EVERY_MS;
      // Marked now so a status read while this one reads main starts no second fetch.
      if (fetching) upstreamTriedAt = now();
      if (!read || now() - (checkedAt ?? 0) >= (options.everyMs ?? EVERY_MS)) await refresh();
      // After the read: the timeline's first reading never waits on, or races, the fetch.
      if (fetching) void fetchUpstream();
      return withUpdateWork(status(), saving);
    },
    // Reads main and upstream again; nothing builds until Build main is pressed.
    checkNow: async () => {
      await fetchUpstream();
      await refresh();
      return withUpdateWork(status(), saving);
    },
    openReleasePage: async () => {},
    install,
    follow,
    installFollowed,
    unfollow: () => {
      followed = undefined;
    },
    later: async () => {
      if (!restart?.cancel() && saving.later()) installing = false;
      return withUpdateWork(status(), saving);
    },
    ...(restart
      ? {
          toLatest: {
            state: () =>
              restart.state({
                commit: checkFailed ? null : (read?.main ?? null),
                ahead: !checkFailed && read?.mainAhead === true,
              }),
            underWay: () => restart.underWay() !== null,
            // The status sent with the offer names the same main as the offer.
            offer: async () => {
              await refresh();
              return restart.offer();
            },
            start: restart.start,
          },
        }
      : {}),
    dispose: () => {
      restart?.dispose();
      stopBuild();
    },
  };
}
