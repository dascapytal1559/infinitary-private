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
// like what happened since". Each case is a repository as this fork keeps one, with FORK.md's
// table, commits naming their rows and upstream's note files, and an installed app built from
// one of its commits. The log is read back as the app reads it.

const SCRIPT = resolve("fork/change-log.ts");
const APP_VERSION = "0.8.19";

type Row = [name: string, area: string];
const SUNS: Row = ["Project suns", "Home page"];
const UPDATER: Row = ["The fork's own updater", "Updates and builds"];
const HOOKS: Row = ["Checks by day", "Not listed"];

const page = (rows: Row[]) => `# Infinitary fork

## Every departure from upstream

| File | What it does | Why | Area |
| --- | --- | --- | --- |
${rows.map(([name, area]) => `| ${name} ([a.ts](src/a.ts)) | Does it | He asked | ${area} |`).join("\n")}

## Going live
`;

const upstreamNote = (id: string, title: string, extra: Partial<NoteEntry> = {}) =>
  JSON.stringify({
    entries: [
      { id, kind: "fix", title, area: "tasks", provenance: { origin: "change" }, ...extra },
    ],
  });

async function fork(rows: Row[]) {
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
    "FORK.md": page(rows),
  });
  installed(first);
  return { repo, out, commit, installed, write, log, first };
}

const told = (entries: NoteEntry[]) =>
  entries.map(({ kind, title, body, area }) => ({ kind, title, body, area }));

describe("a build's change log", () => {
  it("tells the fork's own changes by feature, tagged by what they did, and leaves out internal work", async () => {
    const f = await fork([SUNS, UPDATER, HOOKS]);
    await f.commit(
      "fix(update): reopen in front after an update\n\nFork-Feature: the-forks-own-updater",
    );
    await f.commit("test(update): cover the reopen\n\nFork-Feature: the-forks-own-updater");
    await f.commit("perf(crew)!: draw suns once\n\nFork-Feature: project-suns");
    await f.commit("fix(crew): keep a sun's icon\n\nFork-Feature: project-suns");
    await f.commit("fix(crew): keep a sun's icon\n\nFork-Feature: project-suns");
    await f.commit("feat(fork): run fewer checks by day\n\nFork-Feature: checks-by-day");
    await f.commit("feat(tasks): a change of upstream's own");
    await f.commit(
      "feat(settings): choose which cards notify\n\nFork-Feature: project-suns\nFork-Feature: choose-which-cards-notify",
      { "FORK.md": page([SUNS, UPDATER, HOOKS, ["Choose which cards notify", "Settings"]]) },
    );
    const to = await f.commit(
      "fix(settings): line its switches up\n\nFork-Feature: choose-which-cards-notify",
    );

    await f.write(to);

    expect(told(f.log().entries)).toEqual([
      {
        kind: "fix",
        title: "The fork's own updater",
        body: "Reopen in front after an update.",
        area: "fork",
      },
      {
        kind: "improvement",
        title: "Project suns",
        body: "Draw suns once. Keep a sun's icon.",
        area: "fork",
      },
      {
        kind: "feature",
        title: "Choose which cards notify",
        body: "Choose which cards notify.",
        area: "fork",
      },
    ]);
  });

  it("calls a renamed feature improved, not added, by the commits the file moved to its new name", async () => {
    const f = await fork([SUNS]);
    const older = await f.commit("feat(crew): name each sun\n\nFork-Feature: project-suns");
    f.installed(older);
    const since = await f.commit("feat(crew): give a sun an icon\n\nFork-Feature: project-suns");
    const line = (commit: string) => `${commit.slice(0, 10)}\tproject-centers\ta subject\n`;
    const to = await f.commit("docs(fork): rename the row", {
      "FORK.md": page([["Project centers", "Home page"]]),
      "fork/commit-features.tsv": line(older) + line(since),
    });

    await f.write(to);

    expect(told(f.log().entries)).toEqual([
      {
        kind: "improvement",
        title: "Project centers",
        body: "Give a sun an icon.",
        area: "fork",
      },
    ]);
  });

  it("adds upstream's notes the installed build lacks, in upstream's words and with no highlight or picture", async () => {
    const f = await fork([SUNS]);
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
    const f = await fork([SUNS]);
    const middle = await f.commit("feat(crew): name each sun\n\nFork-Feature: project-suns");
    await f.write(middle);
    const kept = readFileSync(f.out, "utf8");
    f.installed(middle, kept);

    await f.write(middle);
    expect(readFileSync(f.out, "utf8")).toBe(kept);

    const to = await f.commit("fix(crew): keep a sun's icon\n\nFork-Feature: project-suns");
    await f.write(to);

    const { version, releases, entries } = f.log();
    expect(version).toBe(`0.8.19+${to.slice(0, 7)}`);
    expect(releases.map((release) => release.version)).toEqual([
      `0.8.19+${middle.slice(0, 7)}`,
      `0.8.19+${to.slice(0, 7)}`,
    ]);
    expect(entries.map(({ body }) => body)).toEqual(["Keep a sun's icon."]);
  });

  it("fails and writes nothing when the installed build's commit is not in the repository", async () => {
    const f = await fork([SUNS]);
    f.installed("c".repeat(40));

    await expect(f.write(f.first)).rejects.toMatchObject({ code: 1 });

    expect(existsSync(f.out)).toBe(false);
  });
});
