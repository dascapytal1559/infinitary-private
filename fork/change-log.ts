/**
 * Writes the change log a fork build carries, in the format of upstream's own
 * release catalog, so upstream's What's new note shows it on that build's
 * first start (FORK.md, "Going live"): everything between the installed app's
 * commit and the one being built. `fork/go-live.sh` runs it and packages
 * upstream's placeholder when it fails, so it writes nothing until the log
 * passes the check the app makes.
 *
 *   node fork/change-log.ts --app <Infinitary.app> --app-version <v>
 *     --source <commit> --version <v> --out <file> [--repo <dir>]
 *
 * `--app` is the installed app and `--app-version` the version it reports;
 * `--version` is the one the new build reports.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import {
  type Catalog,
  type EntryKind,
  type NoteEntry,
  PACKAGED_PICTURES_DIR,
  type ReleaseManifest,
  verifyCatalog,
} from "../src/core/releaseNotes/catalog.ts";
import { noteVersion } from "../src/core/releaseTracking.ts";
import { listedRows, rowId, rowIds } from "../src/shared/forkTable.ts";

const PAGE = "FORK.md";
const COMMIT_ROWS = "fork/commit-features.tsv";
const NOTES = "release-notes/changes";
/** An entry's body holds 600 characters; the rest is for " And 99 more.". */
const BODY_ROOM = 580;
/** The commits a person can notice; upstream's notes leave out the same kinds of internal work. */
const NOTICED = /^(feat|fix|perf)(?:\([^)]*\))?!?: (.+)$/;

type Change = { type: string; words: string };

const { values } = parseArgs({
  options: {
    app: { type: "string" },
    "app-version": { type: "string" },
    source: { type: "string" },
    version: { type: "string" },
    out: { type: "string" },
    repo: { type: "string", default: "." },
  },
});

function need(name: keyof typeof values): string {
  const value = values[name];
  if (!value) throw new Error(`--${name} is missing`);
  return value;
}

function git(args: string[], input?: string): Buffer {
  return execFileSync("git", ["-C", need("repo"), ...args], {
    input,
    maxBuffer: 256 * 1024 * 1024,
  });
}

const lines = (output: Buffer) => output.toString("utf8").split("\n").filter(Boolean);

/** The files at `commit`, by path, without the ones it lacks: one git process for them all. */
function filesAt(commit: string, paths: string[]): Map<string, string> {
  const files = new Map<string, string>();
  const read = git(["cat-file", "--batch"], paths.map((path) => `${commit}:${path}\n`).join(""));
  let at = 0;
  for (const path of paths) {
    const end = read.indexOf("\n", at);
    const header = read.toString("utf8", at, end);
    at = end + 1;
    if (header.endsWith(" missing")) continue;
    const size = Number(header.split(" ").at(-1));
    files.set(path, read.toString("utf8", at, at + size));
    at += size + 1;
  }
  return files;
}

/** The changes' own words as sentences, each once, as many as an entry holds. */
function sentences(changes: Change[]): string {
  const all = [...new Set(changes.map(({ words }) => words))].map(
    (words) => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`,
  );
  let body = "";
  let shown = 0;
  for (const sentence of all) {
    if (body.length + 1 + sentence.length > BODY_ROOM) break;
    body = body ? `${body} ${sentence}` : sentence;
    shown += 1;
  }
  return shown < all.length ? `${body} And ${all.length - shown} more.`.trim() : body;
}

/** One entry for each FORK.md row Settings lists that a commit since `from` served. */
function forkEntries(from: string, to: string): NoteEntry[] {
  const files = filesAt(to, [PAGE, COMMIT_ROWS]);
  const listed = new Map(
    listedRows(files.get(PAGE) ?? "").map(({ name }) => [rowId(name), name] as const),
  );
  const idsOf = (cell: string) => cell.split(",").map((id) => id.trim());
  // Its line in the file wins over a commit's trailers, as in fork/ledger.sh.
  const assigned = new Map(
    (files.get(COMMIT_ROWS) ?? "").split("\n").flatMap((line) => {
      const [commit, ids] = line.split("\t");
      return commit && ids ? [[commit, idsOf(ids)] as const] : [];
    }),
  );
  const commits = lines(
    git([
      "log",
      "--no-merges",
      "--reverse",
      "--format=%H%x09%(trailers:key=Fork-Feature,valueonly,separator=%x2C)%x09%s",
      `${from}..${to}`,
    ]),
  ).map((line) => {
    const [commit = "", trailers = "", ...subject] = line.split("\t");
    const short = commit.slice(0, 10);
    return { short, ids: assigned.get(short) ?? idsOf(trailers), subject: subject.join(" ") };
  });
  // A renamed row is not new: its earlier commits are assigned to its new name in the file.
  const known = rowIds(filesAt(from, [PAGE]).get(PAGE) ?? "");
  const since = new Set(commits.map(({ short }) => short));
  for (const [commit, ids] of assigned) if (!since.has(commit)) for (const id of ids) known.add(id);

  const byRow = new Map<string, Change[]>();
  for (const { ids, subject } of commits) {
    const [, type, words] = NOTICED.exec(subject) ?? [];
    const rows = ids.filter((id) => listed.has(id));
    // One change is told once: under the row it adds, or else the first it names.
    const row = rows.find((id) => !known.has(id)) ?? rows[0];
    if (!type || !words || !row) continue;
    byRow.set(row, [...(byRow.get(row) ?? []), { type, words }]);
  }
  return [...byRow].map(([row, changes]) => {
    const added = changes.filter(({ type }) => type === "feat");
    const isNew = !known.has(row);
    const kind: EntryKind = isNew
      ? "feature"
      : changes.some(({ type }) => type !== "fix")
        ? "improvement"
        : "fix";
    return {
      // The build is in the id, since the note never lists one id twice and a row changes again.
      id: `fork-${to.slice(0, 7)}-${row}`.slice(0, 80),
      kind,
      title: listed.get(row) ?? row,
      // Fixes to a feature nobody has met yet are part of adding it.
      body: sentences(isNew && added.length > 0 ? added : changes),
      area: "fork",
      provenance: { origin: "change" },
    };
  });
}

/** Upstream's own notes that `to` holds and `from` lacks, with no highlight or picture. */
function upstreamEntries(from: string, to: string): NoteEntry[] {
  const paths = git(["diff", "--no-renames", "--name-only", "-z", from, to, "--", NOTES])
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  const notesAt = (commit: string) =>
    [...filesAt(commit, paths).values()].flatMap(
      (file) => (JSON.parse(file) as { entries?: NoteEntry[] }).entries ?? [],
    );
  const had = new Set(notesAt(from).map(({ id }) => id));
  return notesAt(to)
    .filter(({ id }) => !had.has(id))
    .map(({ id, kind, title, body, area, provenance }) => ({
      ...{ id, kind, title, provenance },
      ...(body === undefined ? {} : { body }),
      ...(area === undefined ? {} : { area }),
    }));
}

function installedCommit(resources: string): string {
  const { commit } = JSON.parse(readFileSync(join(resources, "fork-build.json"), "utf8")) as {
    commit: string;
  };
  return lines(git(["rev-parse", "--verify", "--end-of-options", `${commit}^{commit}`]))[0] ?? "";
}

function main(): string {
  const resources = join(need("app"), "Contents", "Resources");
  const out = need("out");
  const to = need("source");
  const from = installedCommit(resources);
  const version = `${need("version")}+${to.slice(0, 7)}`;
  const earlier = noteVersion(resources, need("app-version"));

  // Packaging copies this folder, which stays empty: no entry here keeps a picture.
  mkdirSync(join(dirname(out), PACKAGED_PICTURES_DIR), { recursive: true });
  if (earlier === version) {
    copyFileSync(join(resources, "release-notes.json"), out);
    return `kept the log of ${version}, which is installed`;
  }

  const fork = forkEntries(from, to);
  const upstream = upstreamEntries(from, to);
  const entries = [...fork, ...upstream];
  const release = (name: string, commit: string, entryIds: string[]): ReleaseManifest => ({
    version: name,
    channel: "stable",
    sourceCommit: commit,
    date: lines(git(["show", "-s", "--format=%cs", commit]))[0] ?? "",
    promotedFrom: null,
    entryIds: entryIds.sort(),
  });
  const catalog: Catalog = {
    schema: 1,
    release: { version, sourceCommit: to },
    entries,
    releases: [
      release(earlier, from, []),
      release(
        version,
        to,
        entries.map(({ id }) => id),
      ),
    ],
  };
  const problems = verifyCatalog(catalog, { version, sourceCommit: to });
  if (problems.length > 0) throw new Error(problems.join("; "));
  writeFileSync(out, `${JSON.stringify(catalog, null, 2)}\n`);
  return `${fork.length} fork features and ${upstream.length} upstream changes since ${earlier}`;
}

try {
  console.log(`change-log: ${main()}`);
} catch (error) {
  console.error(`change-log: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
