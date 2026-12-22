import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import type { NoteEntry } from "../src/core/releaseNotes/catalog";
import { loadCatalog } from "../src/core/releaseNotes/startup";
import { noteVersion } from "../src/core/releaseTracking";
import { git } from "../src/core/workspace/git";
import { scratchDir } from "./helpers/scratchDirs";

// The captain: "if we rebuild something and then we restart ... we should get a change log of
// like what happened since". INF-589's row 9, Kun's change the captain chose: each fork change
// writes one plain sentence in an ordinary note, and the build collects those notes the way it
// collects upstream's, never a commit subject. Each case is a repository as this fork keeps one,
// with commits that add note files, and an installed app built from one of its commits. The log
// is read back as the app reads it.

const SCRIPT = resolve("fork/change-log.ts");
const APP_VERSION = "0.8.19";

/** FORK.md as the fork keeps it, listing the rows the commits below name in their trailers. */
const PAGE = `# Infinitary fork

## Every departure from upstream

| File | What it does | Why | Area |
| --- | --- | --- | --- |
| Project suns ([a.ts](src/a.ts)) | Does it | He asked | Home page |
| The fork's own updater ([b.ts](src/b.ts)) | Does it | He asked | Updates and builds |
| Stars on the fork's features ([c.ts](src/c.ts)) | Does it | He asked | Settings |

## Going live
`;

/** A note file as a change adds it under release-notes/changes/. */
const noteFile = (
  entries: Partial<NoteEntry>[],
  exclusions: { id: string; reason: string }[] = [],
) =>
  JSON.stringify({
    entries: entries.map((entry) => ({ kind: "fix", provenance: { origin: "change" }, ...entry })),
    exclusions,
  });

/** A fork note as FORK.md, "Checks by day", says to write one. */
const forkNote = (id: string, kind: NoteEntry["kind"], title: string, body: string) => ({
  id,
  kind,
  title,
  body,
  area: "fork" as const,
  noPicture: "A fork build's note shows no pictures.",
  noDocsSite: "This fork publishes no help site.",
});

const upstreamNote = (id: string, title: string, extra: Partial<NoteEntry> = {}) =>
  noteFile([{ id, title, area: "tasks", ...extra }]);

async function fork() {
  const root = scratchDir("fork-change-log-");
  const repo = join(root, "repo");
  const resources = join(root, "Infinitary.app", "Contents", "Resources");
  const out = join(root, "packaged", "release-notes.json");
  for (const dir of [repo, resources]) mkdirSync(dir, { recursive: true });
  await git(repo, ["init", "-q", "-b", "main"]);
  await git(repo, ["config", "user.name", "Test"]);
  await git(repo, ["config", "user.email", "test@example.com"]);

  const commit = async (message: string, files: Record<string, string> = {}) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    }
    await git(repo, ["add", "-A"]);
    await git(repo, ["commit", "-q", "--allow-empty", "-m", message]);
    return (await git(repo, ["rev-parse", "HEAD"])).trim();
  };
  const installed = (built: string, notes?: string) => {
    writeFileSync(join(resources, "fork-build.json"), JSON.stringify({ commit: built }));
    if (notes) writeFileSync(join(resources, "release-notes.json"), notes);
  };
  /** Runs the script as go-live.sh does, over the commit being built. */
  const write = (source: string) =>
    promisify(execFile)(
      process.execPath,
      [
        ...[SCRIPT, "--app", join(root, "Infinitary.app"), "--app-version", APP_VERSION],
        ...["--source", source, "--version", APP_VERSION, "--out", out],
      ],
      { cwd: repo, env: hostEnv() },
    );
  /** The packaged log as the app that carries it reads it. */
  const log = () => {
    const dir = dirname(out);
    const version = noteVersion(dir, APP_VERSION);
    const load = loadCatalog(dir, version);
    if (load.kind !== "ok") throw new Error("the app cannot read this log");
    return { version, ...load.catalog };
  };
  const first = await commit("feat(crew): start the fork\n\nFork-Feature: project-suns", {
    "FORK.md": PAGE,
  });
  installed(first);
  return { repo, out, commit, installed, write, log, first };
}

const told = (entries: NoteEntry[]) =>
  entries.map(({ kind, title, body, area }) => ({ kind, title, body, area }));

describe("a build's change log", () => {
  it("tells each fork change in the one sentence its note wrote, under This fork", async () => {
    const f = await fork();
    await f.commit(
      "feat(settings): star the fork's features\n\nFork-Feature: stars-on-the-forks-features",
      {
        "release-notes/changes/fork-stars.json": noteFile([
          forkNote(
            "fork-stars",
            "feature",
            "Stars on the fork's features",
            "Star a feature to find it again later.",
          ),
        ]),
      },
    );
    const to = await f.commit(
      "fix(update): reopen in front after an update\n\nFork-Feature: the-forks-own-updater",
      {
        "release-notes/changes/fork-updater-front.json": noteFile([
          forkNote(
            "fork-updater-front",
            "fix",
            "The fork's own updater",
            "The app comes back in front of other windows after it installs a build.",
          ),
        ]),
      },
    );

    await f.write(to);

    expect(told(f.log().entries)).toEqual([
      {
        kind: "feature",
        title: "Stars on the fork's features",
        body: "Star a feature to find it again later.",
        area: "fork",
      },
      {
        kind: "fix",
        title: "The fork's own updater",
        body: "The app comes back in front of other windows after it installs a build.",
        area: "fork",
      },
    ]);
  });

  it("quotes no commit subject: a change with no note, or only an exclusion, adds nothing", async () => {
    const f = await fork();
    await f.commit(
      "fix: account for starredForkFeatures in actionCoverage and fix slot 175 test insert\n\nFork-Feature: stars-on-the-forks-features",
    );
    const to = await f.commit("perf(crew)!: draw suns once\n\nFork-Feature: project-suns", {
      "release-notes/changes/fork-suns-once.json": noteFile(
        [],
        [
          {
            id: "fork-suns-once",
            reason: "Draws the same suns with fewer passes; nothing looks different.",
          },
        ],
      ),
    });

    await f.write(to);

    expect(f.log().entries).toEqual([]);
  });

  it("adds upstream's notes the installed build lacks, in upstream's words and with no highlight or picture", async () => {
    const f = await fork();
    const had = upstreamNote("board-reads-faster", "The board reads faster");
    const from = await f.commit("chore: sync", { "release-notes/changes/board.json": had });
    f.installed(from);
    await git(f.repo, [
      "mv",
      "release-notes/changes/board.json",
      "release-notes/changes/moved.json",
    ]);
    const to = await f.commit("chore: sync again", {
      "release-notes/changes/lines.json": upstreamNote(
        "activity-one-line",
        "Activity times stay on one line",
        {
          body: "A long day no longer wraps.",
          highlight: 1,
          picture: {
            dark: "activity-one-line-dark.webp",
            light: "activity-one-line-light.webp",
            alt: "The Activity panel",
          },
        },
      ),
    });

    await f.write(to);

    expect(f.log().entries).toEqual([
      {
        id: "activity-one-line",
        kind: "fix",
        title: "Activity times stay on one line",
        body: "A long day no longer wraps.",
        area: "tasks",
        provenance: { origin: "change" },
      },
    ]);
  });

  it("starts at the version the installed build's own note went by, and keeps that log when the same commit is built again", async () => {
    const f = await fork();
    const middle = await f.commit("feat(crew): name each sun\n\nFork-Feature: project-suns", {
      "release-notes/changes/fork-sun-names.json": noteFile([
        forkNote(
          "fork-sun-names",
          "feature",
          "Project suns",
          "Each sun carries its project's name.",
        ),
      ]),
    });
    await f.write(middle);
    const kept = readFileSync(f.out, "utf8");
    f.installed(middle, kept);

    await f.write(middle);
    expect(readFileSync(f.out, "utf8")).toBe(kept);

    const to = await f.commit("fix(crew): keep a sun's icon\n\nFork-Feature: project-suns", {
      "release-notes/changes/fork-sun-icon.json": noteFile([
        forkNote("fork-sun-icon", "fix", "Project suns", "A sun keeps its project's icon."),
      ]),
    });
    await f.write(to);

    const { version, releases, entries } = f.log();
    expect(version).toBe(`0.8.19+${to.slice(0, 7)}`);
    expect(releases.map((release) => release.version)).toEqual([
      `0.8.19+${middle.slice(0, 7)}`,
      `0.8.19+${to.slice(0, 7)}`,
    ]);
    expect(entries.map(({ body }) => body)).toEqual(["A sun keeps its project's icon."]);
  });

  it("fails and writes nothing when the installed build's commit is not in the repository", async () => {
    const f = await fork();
    f.installed("c".repeat(40));

    await expect(f.write(f.first)).rejects.toMatchObject({ code: 1 });

    expect(existsSync(f.out)).toBe(false);
  });
});
