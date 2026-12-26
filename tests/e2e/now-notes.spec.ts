import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { regionShot } from "./pictures";
import { seedHostedOrigins, seedProject } from "./projectSeed";
import { expandDock, nowFrame } from "./rails";
import { clickInBody, shownEntry } from "./stack";
import { focusOn } from "./windowKeys";

/**
 * The Tasks panel's Notes group (the ask: a Notes section under Waiting on
 * you, with Waiting on you left as it is). Data: a
 * decision and a note put aside on one task, both of which belong to Waiting
 * on you, an open note on another task and an open first mate note about no
 * task. Signal: the rows Notes lists, the card a press shows, the card the
 * row's check closes, and the keys that reach and fold them. Hidden Electron
 * with the mock provider; no sign-in or real data. Pictures of the panel when
 * NOW_NOTES_EVIDENCE names a folder.
 */

const evidence = process.env.NOW_NOTES_EVIDENCE;

const TASKS = [
  { id: "launch", title: "Prepare the launch checklist" },
  { id: "pricing", title: "Refresh the pricing page" },
] as const;

const TASK_NOTE_TITLE = "The pricing page is live";

// Oldest first: the decision is the card the stack opens on, so no note is read before a press.
const CARDS = [
  { id: "card-choice", taskId: "launch", title: "Choose the launch window" },
  { id: "card-aside", taskId: "launch", title: "Every checklist item has an owner" },
  { id: "card-task-note", taskId: "pricing", title: TASK_NOTE_TITLE },
  { id: "card-mate-note", title: "The release notes are ready to read" },
] as const;

function repo(dir: string): string {
  const git = (...args: string[]) => execFileSync("git", args, { stdio: "pipe" });
  git("init", "--initial-branch=main", dir);
  git("-C", dir, "config", "user.name", "Test");
  git("-C", dir, "config", "user.email", "test@localhost");
  git("-C", dir, "commit", "--allow-empty", "-m", "init");
  return dir;
}

function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    const now = Date.now();
    seedProject(db, {
      id: "repo-inf",
      path: repo(join(userDataDir, "harbour")),
      name: "harbour",
      setupKind: "clone",
      origin: "https://github.com/o/harbour.git",
      runsOn: null,
      delivery: "direct-pr",
      addedAt: now,
      key: "HAR",
    });
    seedHostedOrigins(db, userDataDir);
    const tasks = new TaskService({ db, strict: true });
    for (const task of TASKS) seedTask(tasks, { ...task, repoId: "repo-inf", status: "idle" });
    const cards = new CardStore(db);
    CARDS.forEach((card, order) => {
      const author = "taskId" in card ? "crewmate" : "firstmate";
      cards.upsert({
        id: card.id,
        ...("taskId" in card ? { taskId: card.taskId } : {}),
        author,
        meta: author,
        title: card.title,
        priority: 20,
        status: "ready",
        createdAt: now - (CARDS.length - order) * 600_000,
        body: `<p>${card.title}</p>`,
        actions:
          card.id === "card-choice"
            ? [
                { id: "yes", label: "Yes", default: true },
                { id: "no", label: "Not yet" },
              ]
            : [],
        ...(card.id === "card-aside" ? { minimized: true } : {}),
      });
    });
  } finally {
    db.close();
  }
}

const notes = (page: Page) => nowFrame(page).locator('[data-now-group="notes"]');
const rows = (page: Page) => notes(page).locator("[data-now-note]");
const row = (page: Page, id: string) => notes(page).locator(`[data-now-note="${id}"]`);
const header = (page: Page) => nowFrame(page).locator('[data-now-group-header="notes"]');
const openCards = (page: Page) =>
  page.evaluate(async () => (await window.infinitary.cards.list()).map((card) => card.id).sort());

test("Notes lists every open note under Waiting on you, shows one on a press and closes one from its check", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-now-notes-");
  seed(userDataDir);
  const { app, page, close } = await launchApp({ userDataDir, withMockProvider: true });
  const picture = async (name: string) => {
    if (evidence)
      await regionShot(page.locator('[data-side-panel="now"]'), join(evidence, `${name}.png`));
  };
  try {
    await resizeWindow(app, page, { width: 1280, height: 820 });
    await expandDock(page, "now");

    await test.step("the open notes list newest first, without the one put aside", async () => {
      await expect(rows(page)).toHaveCount(2);
      await expect(rows(page).nth(0)).toHaveAccessibleName(
        "First mate · The release notes are ready to read · new",
      );
      await expect(rows(page).nth(1)).toHaveAccessibleName(
        /^HAR-\d+ · The pricing page is live · new$/,
      );
      await expect(header(page)).toContainText("notes");
      await expect(header(page)).toContainText("2 new");
      const groups = await nowFrame(page)
        .locator("[data-now-group]")
        .evaluateAll((all) => all.map((group) => group.getAttribute("data-now-group")));
      expect(groups.slice(0, 2)).toEqual(["waiting", "notes"]);
      await picture("tasks-panel-notes");
    });

    await test.step("a press shows the note's card, which is then read", async () => {
      await clickInBody(row(page, "card-task-note"));
      await expect(shownEntry(page)).toContainText(TASK_NOTE_TITLE);
      await expect(row(page, "card-task-note")).toHaveAttribute("data-now-selected", "");
      await expect(row(page, "card-task-note")).toHaveAccessibleName(
        /^HAR-\d+ · The pricing page is live$/,
      );
      if (evidence) await page.screenshot({ path: join(evidence, "window-note-shown.png") });
    });

    await test.step("Right arrow reaches the row's check, and Enter closes the note", async () => {
      await focusOn(row(page, "card-mate-note"));
      await page.keyboard.press("ArrowRight");
      const check = notes(page).locator('[data-now-check="card-mate-note"]');
      await expect(check).toBeFocused();
      await expect(check).toHaveAccessibleName("Got it · The release notes are ready to read");
      await picture("tasks-panel-notes-check");
      await page.keyboard.press("Enter");
      await expect
        .poll(() => openCards(page))
        .toEqual(["card-aside", "card-choice", "card-task-note"]);
      await expect(rows(page)).toHaveCount(1);
      await expect(row(page, "card-task-note")).toBeFocused();
    });

    await test.step("the heading folds and opens from the keyboard, keeping its count", async () => {
      await focusOn(header(page));
      await page.keyboard.press("ArrowLeft");
      await expect(rows(page)).toHaveCount(0);
      await expect(header(page)).toContainText("1");
      await picture("tasks-panel-notes-folded");
      await page.keyboard.press("ArrowRight");
      await expect(rows(page)).toHaveCount(1);
    });

    await test.step("typed words narrow the notes, and Notes leaves with the last one", async () => {
      await page
        .locator('[data-side-panel="now"] header')
        .getByRole("button", { name: "Search tasks" })
        .click();
      const query = nowFrame(page).locator("[data-now-query]");
      await expect(query).toBeFocused();
      await query.pressSequentially("launch");
      await expect(notes(page)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(rows(page)).toHaveCount(1);
      await focusOn(row(page, "card-task-note"));
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await expect(notes(page)).toHaveCount(0);
    });
  } finally {
    await close();
  }
});
