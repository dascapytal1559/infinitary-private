import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { tableRowsReadSettled } from "../../../tests/helpers/tableRowsRead";
import {
  ANTIGRAVITY_TOKEN_FILE_NAME,
  ANTIGRAVITY_UNIFIED_TOKEN_FILE_NAME,
  applyAntigravityLink,
} from "../antigravity/antigravityFolder";
import { antigravityCrewHome } from "../antigravity/antigravityHomes";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { openInMemoryDatabase } from "../storage/db";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";
import {
  OLDER_TEMP_MARKER_NAME,
  provisionTaskTemp,
  removeOwnedTempFolder,
  TaskTempFiles,
  TEMP_DIR_NAME,
  TEMP_MARKER_NAME,
} from "./taskTemp";

/**
 * The Infinitary rename (step 8 of FI3-1780's plan): a task's temporary
 * folder is marked with Infinitary's marker now, and one Firstmate 3000
 * provisioned before the update is still the app's to remove at the close.
 */
describe("a task's temporary folder across the rename", () => {
  it("removes a folder Firstmate 3000 provisioned under its own marker, and marks new ones Infinitary's", async () => {
    const root = scratchDir("infinitary-task-temp-");
    const older = join(root, "older");
    mkdirSync(join(older, TEMP_DIR_NAME), { recursive: true });
    writeFileSync(join(older, OLDER_TEMP_MARKER_NAME), "fm3000-temp-v1\n");
    writeFileSync(join(older, TEMP_DIR_NAME, "download.zip"), "bytes");
    provisionTaskTemp(older);
    expect(existsSync(join(older, TEMP_MARKER_NAME))).toBe(false);
    const trash = join(root, "trash");
    const removed: string[] = [];
    const result = await removeOwnedTempFolder(older, trash, "older", (dir) => removed.push(dir));
    expect(result).toEqual({ status: "removed", bytes: 5 });
    expect(readdirSync(older)).toEqual([]);
    expect(removed).toHaveLength(1);

    // A marker that is not the app's, under the older name, is never ownership.
    const foreign = join(root, "foreign");
    mkdirSync(join(foreign, TEMP_DIR_NAME), { recursive: true });
    writeFileSync(join(foreign, OLDER_TEMP_MARKER_NAME), "someone else's\n");
    provisionTaskTemp(foreign);
    expect(existsSync(join(foreign, TEMP_MARKER_NAME))).toBe(false);
    expect(await removeOwnedTempFolder(foreign, trash, "foreign", () => {})).toEqual({
      status: "absent",
      bytes: 0,
    });

    const fresh = join(root, "fresh");
    provisionTaskTemp(fresh);
    expect(readdirSync(fresh).sort()).toEqual([TEMP_MARKER_NAME, TEMP_DIR_NAME].sort());
  });
});

/**
 * A pass reads only the closes since the last one (INF-3032), so a removal
 * its computer could not make yet comes back at the next pass with no close.
 */
describe("closed tasks' temporary folders", () => {
  it("tries a computer's removal again at the next pass, with no new close", async () => {
    const paths = appPathsFor(scratchDir("infinitary-task-temp-retry-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "away", title: "away", status: "cancelled", deviceId: "mini" });
    const asked: (string | null | undefined)[] = [];
    let inReach = false;
    const temp = new TaskTempFiles({
      paths,
      tasks,
      deleteInBackground: () => {},
      now: () => 2_000,
      removePlaced: async (record) => {
        asked.push(record.deviceId);
        return inReach
          ? { status: "removed", bytes: 5 }
          : { status: "pending", bytes: 0, reason: "its computer is out of reach" };
      },
    });
    await temp.sweep();
    inReach = true;
    await temp.sweep();
    expect(asked).toEqual(["mini", "mini"]);
    expect(tasks.timeline("away").map((event) => event.text)).toEqual(
      expect.arrayContaining([
        "temporary files kept: its computer is out of reach",
        "temporary files removed, 5 B",
      ]),
    );
  });

  /**
   * Every pass tries each folder it kept again and says why it keeps it
   * once. Finding that earlier note by reading each kept task's whole
   * timeline held the main thread for over a second after a start, on a
   * record with thousands of tasks kept on computers out of reach (INF-5047).
   */
  it("finds a kept folder's earlier note without decoding the task's history", async () => {
    const paths = appPathsFor(scratchDir("infinitary-task-temp-history-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "away", title: "away", status: "cancelled", deviceId: "mini" });
    for (let step = 1; step <= 40; step += 1)
      tasks.note("away", `step ${step} of the work is done`, { news: false });
    const temp = new TaskTempFiles({
      paths,
      tasks,
      deleteInBackground: () => {},
      now: () => 2_000,
      removePlaced: async () => ({
        status: "pending",
        bytes: 0,
        reason: "its computer is out of reach",
      }),
    });
    await temp.sweep();
    const { rows } = await tableRowsReadSettled("task_events", () => temp.sweep());
    // The one row read is the note it found, so it writes no second one.
    expect(rows).toHaveLength(1);
    expect(
      tasks
        .timeline("away")
        .filter((event) => event.text === "temporary files kept: its computer is out of reach"),
    ).toHaveLength(1);
  });
});

/**
 * What a move leaves on this computer (docs/helper.md, "What a move does with
 * each thing a task holds": "its temporary folder goes at the task's close").
 * Four tasks that moved to a work computer closed there and left 4.3 GiB of
 * temporary folders here: the close asked only the computer they ran on.
 */
describe("the temporary folder a moved task left on this computer", () => {
  it("goes at the close while the task's computer is out of reach, and each computer's removal is noted once", async () => {
    const paths = appPathsFor(scratchDir("infinitary-task-temp-moved-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "moved", title: "moved", status: "cancelled", deviceId: "mini" });
    const folder = join(paths.crewmatesDir, "moved");
    provisionTaskTemp(folder);
    writeFileSync(join(folder, TEMP_DIR_NAME, "engine-climb.log"), "x".repeat(2048));
    mkdirSync(join(folder, "evidence"));
    let inReach = false;
    let clock = 1_000;
    const started = () =>
      new TaskTempFiles({
        paths,
        tasks,
        deleteInBackground: () => {},
        now: () => clock,
        removePlaced: async () => {
          if (!inReach) throw new Error("This task's computer is out of reach.");
          return { status: "removed", bytes: 5 };
        },
      });
    const notes = () =>
      tasks
        .timeline("moved")
        .map((event) => event.text)
        .filter((text) => text.startsWith("temporary files"));

    const temp = started();
    clock = 2_000;
    await temp.sweep();
    expect(readdirSync(folder)).toEqual(["evidence"]);
    expect(notes()).toEqual([
      "temporary files removed, 2 KB",
      "temporary files kept: its computer is out of reach",
    ]);

    inReach = true;
    await temp.sweep();
    // The app starts again: that computer answers the same order as it did before.
    await started().sweep();
    expect(notes()).toEqual([
      "temporary files removed, 2 KB",
      "temporary files kept: its computer is out of reach",
      "temporary files removed, 5 B",
    ]);
  });
});

/**
 * A start asks every closed task's computer again before that computer is in
 * contact, so a task closed hours earlier said its files were kept after that
 * computer had removed them. Of 147 such lines on one record, 27 had no
 * removal line before them: removing an empty folder writes none.
 */
describe("a closed task's other computer after the app starts again", () => {
  function closedOnMini(answer: { bytes: number }) {
    const paths = appPathsFor(scratchDir("infinitary-task-temp-restart-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    let clock = 1_000;
    const mini = { inReach: true };
    const started = () =>
      new TaskTempFiles({
        paths,
        tasks,
        deleteInBackground: () => {},
        now: () => clock,
        removePlaced: async () => {
          if (!mini.inReach) throw new Error("This task's computer is out of reach.");
          return { status: "removed", bytes: answer.bytes };
        },
      });
    const run = started();
    seedTask(tasks, { id: "done", title: "done", status: "cancelled", deviceId: "mini" });
    clock = 2_000;
    const notes = () =>
      tasks
        .timeline("done")
        .map((event) => event.text)
        .filter((text) => text.startsWith("temporary files"));
    return { mini, run, startAgain: started, notes };
  }

  it.each([
    { folder: "a folder with files", bytes: 16_384, line: ["temporary files removed, 16 KB"] },
    { folder: "an empty folder", bytes: 0, line: [] },
  ])("never says $folder it removed before the start was kept", async ({ bytes, line }) => {
    const { mini, run, startAgain, notes } = closedOnMini({ bytes });
    await run.sweep();
    expect(notes()).toEqual(line);

    mini.inReach = false;
    await startAgain().sweep();
    expect(notes()).toEqual(line);
  });

  it("still clears a folder that was kept before the start, once the computer is in reach", async () => {
    const { mini, run, startAgain, notes } = closedOnMini({ bytes: 16_384 });
    mini.inReach = false;
    await run.sweep();
    const temp = startAgain();
    await temp.sweep();
    expect(notes()).toEqual(["temporary files kept: its computer is out of reach"]);

    mini.inReach = true;
    await temp.sweep();
    expect(notes()).toEqual([
      "temporary files kept: its computer is out of reach",
      "temporary files removed, 16 KB",
    ]);
  });
});

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => !lstatSync(join(dir, name)).isDirectory())
    .map((name) => name.split(sep).join("/"))
    .sort();
}

/** An account's token file, outside every task's folder, as an account's own folder keeps it. */
function accountToken(): string {
  const folder = join(scratchDir("infinitary-task-temp-account-"), "antigravity-cli");
  mkdirSync(folder);
  writeFileSync(join(folder, ANTIGRAVITY_TOKEN_FILE_NAME), "fake-token-of-the-account");
  return join(folder, ANTIGRAVITY_TOKEN_FILE_NAME);
}

function closedTemp(paths: ReturnType<typeof appPathsFor>, tasks: TaskService): TaskTempFiles {
  return new TaskTempFiles({
    paths,
    tasks,
    deleteInBackground: () => {},
    now: () => 2_000,
    removePlaced: async () => ({ status: "absent", bytes: 0 }),
  });
}

/**
 * A work computer's copy of a placed Antigravity task's record brought the
 * account's sign-in home as a plain file, before that computer's copy left
 * it out, and this Mac kept it in the record for good: nothing removed it.
 * The program's own conversations beside it kept Google's and X's words past
 * their days (INF-17920: they "no longer stay in the Antigravity program's
 * own conversation store: in a task's folder, open, closed or set aside").
 * The close removes that folder whole once the task's programs have ended; a
 * run still going in an open task keeps its own.
 */
describe("the Antigravity program's folder in a closed task's record", () => {
  it("goes with the sign-in a work computer's copy brought home, and the app's own record stays", async () => {
    const paths = appPathsFor(scratchDir("infinitary-task-temp-sign-in-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "placed", title: "placed", status: "cancelled", deviceId: "mini" });
    const record = crewmateSessionsDir(paths, "placed");
    const program = join(await antigravityCrewHome(record), "antigravity-cli");
    mkdirSync(join(program, "conversations"), { recursive: true });
    writeFileSync(join(program, ANTIGRAVITY_TOKEN_FILE_NAME), "fake-token-copied-home");
    writeFileSync(join(program, ANTIGRAVITY_UNIFIED_TOKEN_FILE_NAME), "fake-token-copied-home");
    writeFileSync(join(program, "conversations", "c1.pb"), "conversation");
    writeFileSync(join(record, "session-1.jsonl"), '{"type":"user"}\n');

    await closedTemp(paths, tasks).sweep();

    expect(filesUnder(record)).toEqual(["session-1.jsonl"]);
    expect(existsSync(join(record, "antigravity"))).toBe(false);
  });

  // Windows and a user who may write anywhere refuse no removal by a folder's mode.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "goes at a later pass when it could not go at the close",
    async () => {
      const paths = appPathsFor(scratchDir("infinitary-task-temp-store-"));
      const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
      seedTask(tasks, { id: "closed", title: "closed", status: "cancelled" });
      const record = crewmateSessionsDir(paths, "closed");
      const conversations = join(record, "antigravity/antigravity-cli/conversations");
      mkdirSync(conversations, { recursive: true });
      writeFileSync(join(conversations, "c1.db"), "conversation");
      chmodSync(conversations, 0o500);
      const temp = closedTemp(paths, tasks);

      await temp.sweep();
      chmodSync(conversations, 0o700);
      expect(filesUnder(record)).toEqual(["antigravity/antigravity-cli/conversations/c1.db"]);

      await temp.sweep();
      expect(filesUnder(record)).toEqual([]);
    },
  );

  it.each([
    { kind: "a symbolic link", platform: "linux" },
    { kind: "a hard link", platform: "win32" },
  ] as const)(
    "keeps an open task's sign-in linked as $kind and takes a closed task's link down without following it",
    async ({ platform }) => {
      const paths = appPathsFor(scratchDir("infinitary-task-temp-sign-in-links-"));
      const tasks = new TaskService({
        db: openInMemoryDatabase(),
        now: () => 1_000,
        strict: true,
      });
      seedTask(tasks, { id: "running", title: "running", status: "running" });
      seedTask(tasks, { id: "closed", title: "closed", status: "cancelled" });
      const account = accountToken();
      const link = async (task: string) => {
        const home = await antigravityCrewHome(crewmateSessionsDir(paths, task));
        const from = join(home, "antigravity-cli", ANTIGRAVITY_TOKEN_FILE_NAME);
        applyAntigravityLink({ from, to: account }, platform);
        return from;
      };
      const running = await link("running");
      const closed = await link("closed");

      await closedTemp(paths, tasks).sweep();

      expect(existsSync(dirname(closed))).toBe(false);
      if (platform === "win32") expect(statSync(running).ino).toBe(statSync(account).ino);
      else expect(readlinkSync(running)).toBe(account);
      expect(readFileSync(account, "utf8")).toBe("fake-token-of-the-account");
    },
  );

  // Earlier versions linked the whole program folder to the account's own,
  // so a name inside it is the account's sign-in itself.
  it("never reaches the account's sign-in through a program folder an earlier version linked", async () => {
    const paths = appPathsFor(scratchDir("infinitary-task-temp-sign-in-folder-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "closed", title: "closed", status: "cancelled" });
    const account = accountToken();
    const home = await antigravityCrewHome(crewmateSessionsDir(paths, "closed"));
    symlinkSync(join(account, ".."), join(home, "antigravity-cli"), "dir");

    await closedTemp(paths, tasks).sweep();

    expect(readFileSync(account, "utf8")).toBe("fake-token-of-the-account");
  });
});
