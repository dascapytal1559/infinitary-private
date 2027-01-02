import { createHash } from "node:crypto";
import { chmodSync, createReadStream, mkdirSync, type ReadStream, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { encodeClaudeProjectDir } from "../claude/claudeTranscript";
import { recordLooksHere, recordPlaces } from "../standby/lookThread";
import { keptJobsFile } from "../tasks/keptJobs";
import { keepLeftovers } from "../tasks/leftBehind";
import { taskStopsCommand } from "../tasks/taskStops";
import { crossesInMove, hashFile, listRecord, toRecordPath } from "./record";

/**
 * INF-4260's plan, piece 11: Windows refuses to rename or remove a folder
 * holding an open file, and a copy is renamed into place, or a record set
 * aside, right after its files are hashed. A hash must not answer while its
 * read still holds the file open.
 */
describe("a file's hash", () => {
  it("answers only once the file it read is closed again", async () => {
    const file = join(scratchDir("infinitary-record-hash-"), "transcript.jsonl");
    const data = Buffer.from('{"line":1}\n'.repeat(10_000));
    writeFileSync(file, data);
    const reads: ReadStream[] = [];
    const sha256 = await hashFile(file, (path) => {
      const stream = createReadStream(path);
      reads.push(stream);
      return stream;
    });
    expect(reads).toHaveLength(1);
    expect(reads[0]?.closed).toBe(true);
    expect(sha256).toBe(createHash("sha256").update(data).digest("hex"));
  });
});

/**
 * Outside issue #623's plan, part 2, and the captain's answer that a panel's
 * kept files move with the first mate as card files do: a panel's store
 * crosses in the record, so the copies it names cross beside it.
 */
describe("the record a move carries", () => {
  it("holds each panel's kept files and index beside the panel's workspace", () => {
    const userData = scratchDir("infinitary-record-panel-files-");
    const kept = join(userData, "panel-files", "reports");
    mkdirSync(kept, { recursive: true });
    writeFileSync(join(kept, `${"a".repeat(64)}.file`), "%PDF-1.7\n");
    writeFileSync(join(kept, "kept.json"), "[]");
    mkdirSync(join(userData, "fleet", "personal", "reports"), { recursive: true });
    writeFileSync(join(userData, "fleet", "personal", "reports", "panel.tsx"), "export {};");
    expect(
      listRecord(userData, null, { kinds: false })
        .map(({ path }) => path)
        .sort(),
    ).toEqual([
      "fleet/personal/reports/panel.tsx",
      `panel-files/reports/${"a".repeat(64)}.file`,
      "panel-files/reports/kept.json",
    ]);
  });
});

/**
 * A move or a full standby copy is made from this list, so a file it leaves
 * out is taken from the new home or the copy: only one that went may be.
 */
describe("a record that cannot be looked at", () => {
  it.runIf(process.platform !== "win32" && process.getuid?.() !== 0).each([
    { what: "a folder that cannot be listed", shut: "data/knowledge/notes", mode: 0o000 },
    { what: "a file that cannot be looked at", shut: "data/knowledge/notes", mode: 0o400 },
    { what: "a Claude folder that cannot be reached", shut: "claude/projects", mode: 0o000 },
  ])("fails its list where $what stands", ({ shut, mode }) => {
    const root = scratchDir("infinitary-record-shut-");
    const userData = join(root, "data");
    mkdirSync(join(userData, "knowledge", "notes"), { recursive: true });
    writeFileSync(join(userData, "knowledge", "notes", "tea.md"), "the captain likes tea");
    const claudeDir = join(root, "claude");
    const conversations = join(claudeDir, "projects", encodeClaudeProjectDir(userData));
    mkdirSync(conversations, { recursive: true });
    writeFileSync(join(conversations, "one.jsonl"), '{"type":"user"}\n');
    expect(listRecord(userData, claudeDir, { kinds: false })).toHaveLength(2);
    chmodSync(join(root, ...shut.split("/")), mode);
    try {
      expect(() => listRecord(userData, claudeDir, { kinds: false })).toThrow("EACCES");
    } finally {
      chmodSync(join(root, ...shut.split("/")), 0o700);
    }
  });
});

/**
 * INF-1126's approved plan: a call's sound stays on the first mate's own
 * computer, beside its words, which cross in the record's database. What a
 * copy holds is `keptJobsCopy.test.ts`'s.
 */
describe("the sound of the person's calls in the record", () => {
  it("crosses in a move", () => {
    const userData = scratchDir("infinitary-record-calls-");
    const sound = "calls/0b7e6a52-3c1d-4f7e-9a80-5d2f1c9e4b36.wav";
    mkdirSync(join(userData, "calls"));
    writeFileSync(join(userData, sound), "RIFF");
    writeFileSync(join(userData, "private-sites.json"), "[]");
    const moved = listRecord(userData, null, { kinds: false }).map(({ path }) => path);
    expect(moved.filter(crossesInMove).sort()).toEqual([sound, "private-sites.json"]);
  });
});

/**
 * Outside request #2057: after a first mate's move, Kept running lists every
 * recorded kept job under the computer it runs on, each kept folder stays at
 * its path, and each task's stops and keeps run on the computer that holds
 * them. So the record a move carries holds the home's record of kept jobs,
 * but neither a kept job's folder nor a task's stops file, nor what a close
 * could not stop there (`leftovers.json`), which stay on the computer the
 * move leaves; and a copy kept for a takeover, whose computer is
 * not the one the old home's own jobs run on, leaves the record of kept jobs.
 */
describe("the kept jobs and stops in the record", () => {
  function home() {
    const userData = scratchDir("infinitary-record-kept-");
    const crewmates = join(userData, "crewmates");
    const task = join(crewmates, "task-1");
    mkdirSync(join(task, "sessions"), { recursive: true });
    writeFileSync(join(task, "sessions", "one.jsonl"), '{"type":"session"}\n');
    const stops = taskStopsCommand(task, () => 1_700_000_000_000);
    stops.add({ label: "the dev server", command: "kill 4242" });
    const kept = stops.keep({
      label: "the nightly backup",
      check: "launchctl print gui/501/com.example.backup",
      remove: "launchctl bootout gui/501/com.example.backup",
    }).kept;
    if (!kept) throw new Error("the keep was refused");
    writeFileSync(join(kept.folder, "backup.log"), "backed up 112 files\n");
    // What a close could not stop, which only this computer can clear.
    keepLeftovers(
      task,
      [
        {
          stop: { id: "s3", label: "the scratch machine", command: "tart stop scratch", at: 1 },
          outcome: { label: "the scratch machine", outcome: "timed-out" },
        },
      ],
      [],
    );
    const jobs = keptJobsFile(crewmates);
    writeFileSync(jobs, '{"jobs":[]}\n');
    return {
      userData,
      jobs: toRecordPath(relative(userData, jobs)),
      folder: toRecordPath(relative(userData, kept.folder)),
    };
  }

  it("crosses in a move with the record of kept jobs, leaving each task's stops and leftovers and each kept folder", () => {
    const { userData, jobs, folder } = home();
    const all = listRecord(userData, null, { kinds: false }).map(({ path }) => path);
    expect(all.sort()).toEqual([
      "crewmates/.left-behind/task-1",
      "crewmates/task-1/leftovers.json",
      "crewmates/task-1/sessions/one.jsonl",
      "crewmates/task-1/stops.json",
      jobs,
    ]);
    expect(all.some((path) => path.startsWith(`${folder}/`))).toBe(false);
    expect(all.filter(crossesInMove).sort()).toEqual(["crewmates/task-1/sessions/one.jsonl", jobs]);
  });

  it("is kept in a copy with each task's stops and the record of kept jobs", () => {
    const { userData, jobs, folder } = home();
    const copied = recordLooksHere(recordPlaces(userData, null)).look([]);
    expect(copied.sort()).toEqual([
      "crewmates/.left-behind/task-1",
      "crewmates/task-1/leftovers.json",
      "crewmates/task-1/sessions/one.jsonl",
      "crewmates/task-1/stops.json",
      jobs,
    ]);
    expect(copied.some((path) => path.startsWith(`${folder}/`))).toBe(false);
  });
});
