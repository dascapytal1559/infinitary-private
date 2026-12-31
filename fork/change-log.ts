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
  PACKAGED_PICTURES_DIR,
  type ReleaseManifest,
  verifyCatalog,
} from "../src/core/releaseNotes/catalog.ts";
import { createNotesReader } from "../src/core/releaseNotes/gitNotes.ts";
import { noteVersion } from "../src/core/releaseTracking.ts";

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

/** The fork's own notes, which its changes write in the This fork area (FORK.md, "Checks by day"), and upstream's. */
const notesBetween = createNotesReader(async (args, input) => git(args, input).toString("utf8"));

const lines = (output: Buffer) => output.toString("utf8").split("\n").filter(Boolean);

function installedCommit(resources: string): string {
  const { commit } = JSON.parse(readFileSync(join(resources, "fork-build.json"), "utf8")) as {
    commit: string;
  };
  return lines(git(["rev-parse", "--verify", "--end-of-options", `${commit}^{commit}`]))[0] ?? "";
}

async function main(): Promise<string> {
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

  const { entries } = await notesBetween(from, to);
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
  const fork = entries.filter(({ area }) => area === "fork").length;
  return `${fork} fork changes and ${entries.length - fork} upstream changes since ${earlier}`;
}

try {
  console.log(`change-log: ${await main()}`);
} catch (error) {
  console.error(`change-log: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
