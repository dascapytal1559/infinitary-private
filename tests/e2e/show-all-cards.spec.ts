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
import { pager } from "./stack";
import { pressKey, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * Show all on the Tasks panel's Waiting on you heading (INF-556's approved
 * plan, part show-all; the captain's ask: "a button in the 'WAITING ON YOU'
 * row in task panel, called Show all, which brings up the 'Waiting on me'
 * view, with nothing put aside. effectively resets my put aside decisions").
 * Data: two projects, a decision and a note put aside on a task in each,
 * a first mate note put aside about no task, and one decision left out,
 * with the window focused on one project. Signal: every card's saved
 * put-aside state, the other project's card staying aside under the focus,
 * and the saved card view staying Stack (INF-589 row 3, as the captain
 * settled it: Show all is upstream's bring-back with a button and no longer
 * opens or saves the List view); the same move from command search (Show
 * every card). Hidden Electron with the mock provider; no sign-in or real
 * data. Pictures of the panel when SHOW_ALL_EVIDENCE names a
 * folder.
 */

const evidence = process.env.SHOW_ALL_EVIDENCE;

const PROJECTS = [
  { repoId: "repo-inf", name: "infinitary", key: "INF" },
  { repoId: "repo-web", name: "website", key: "WEB" },
] as const;

const TASKS = [
  { id: "inf-launch", title: "Prepare the launch checklist", repoId: "repo-inf" },
  { id: "web-pricing", title: "Refresh the pricing page", repoId: "repo-web" },
] as const;

const CARDS = [
  { id: "card-open", title: "Which test owns the flaky retry?", decision: true, aside: false },
  { id: "card-open-note", title: "The nightly checks passed", decision: false, aside: false },
  {
    id: "card-inf-choice",
    taskId: "inf-launch",
    title: "Choose the launch window",
    decision: true,
    aside: true,
  },
  {
    id: "card-inf-note",
    taskId: "inf-launch",
    title: "The launch checklist has an owner for every item",
    decision: false,
    aside: true,
  },
  {
    id: "card-web-choice",
    taskId: "web-pricing",
    title: "Merge the new pricing page?",
    decision: true,
    aside: true,
  },
  {
    id: "card-mate-note",
    title: "The release notes are ready to read",
    decision: false,
    aside: true,
  },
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
    for (const project of PROJECTS)
      seedProject(db, {
        id: project.repoId,
        path: repo(join(userDataDir, project.name)),
        name: project.name,
        setupKind: "clone",
        origin: `https://github.com/o/${project.name}.git`,
        runsOn: null,
        delivery: "direct-pr",
        addedAt: now,
        key: project.key,
      });
    seedHostedOrigins(db, userDataDir);
    const tasks = new TaskService({ db, strict: true });
    for (const task of TASKS) seedTask(tasks, { ...task, status: "idle" });
    const cards = new CardStore(db);
    CARDS.forEach((card, order) => {
      cards.upsert({
        id: card.id,
        ...("taskId" in card ? { taskId: card.taskId } : {}),
        author: "taskId" in card ? "crewmate" : "firstmate",
        meta: "taskId" in card ? "crewmate" : "firstmate",
        title: card.title,
        priority: 20,
        status: "ready",
        createdAt: now - (CARDS.length - order) * 600_000,
        body: `<p>${card.title}</p>`,
        // A note offers only its acknowledgement.
        actions: card.decision
          ? [
              { id: "yes", label: "Yes", default: true },
              { id: "no", label: "Not yet" },
            ]
          : [],
        ...(card.aside ? { minimized: true } : {}),
      });
    });
  } finally {
    db.close();
  }
}

/** Each card's put-aside state as the first mate's computer saved it. */
function putAside(page: Page): Promise<Record<string, boolean>> {
  return page.evaluate(async () =>
    Object.fromEntries(
      (await window.infinitary.cards.list()).map((card) => [card.id, card.minimized === true]),
    ),
  );
}

const everyCard = (aside: boolean) => Object.fromEntries(CARDS.map((card) => [card.id, aside]));
// Upstream's bring-back leaves the other project's card aside under the window's focus.
const backInFocus = { ...everyCard(false), "card-web-choice": true };
const asSeeded = Object.fromEntries(CARDS.map((card) => [card.id, card.aside]));
const list = (page: Page) => page.locator("[data-card-list-resting]");
const litView = (page: Page) => page.locator("[data-card-view-switch] [data-lit]");
const showAll = (page: Page) => nowFrame(page).locator("[data-now-show-all]");
const pill = (page: Page) => page.locator("[data-project-focus-pill]");
const option = (page: Page, key: string) => page.locator(`[data-project-focus-option="${key}"]`);

test("Show all on Waiting on you brings back every card the project focus lets through, and keeps the card view", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-show-all-");
  seed(userDataDir);
  const { app, page, close } = await launchApp({ userDataDir, withMockProvider: true });
  try {
    await resizeWindow(app, page, { width: 1280, height: 820 });
    await expect.poll(() => putAside(page)).toEqual(asSeeded);

    await test.step("the window is focused on one project, and Waiting on you lists its task", async () => {
      await pressWindowKey(app, "p", ["meta", "shift"]);
      await expect(option(page, "INF")).toBeVisible();
      await option(page, "INF").click();
      await expect(pill(page)).toContainText("infinitary");
      await expandDock(page, "now");
      await expect(nowFrame(page).locator('[data-now-group="waiting"] [data-now-row]')).toHaveCount(
        1,
      );
      if (evidence) {
        await regionShot(
          page.locator('[data-side-panel="now"]'),
          join(evidence, "tasks-panel-after.png"),
        );
      }
    });

    await test.step("Enter on Show all brings back the focused project's cards and keeps the Stack view", async () => {
      await expect(showAll(page)).toHaveAccessibleName("Show all");
      await pressKey(showAll(page), "Enter");
      await expect.poll(() => putAside(page)).toEqual(backInFocus);
      await expect(litView(page)).toHaveAttribute("data-card-view", "stack");
      await expect(list(page)).toHaveCount(0);
      // The focus still holds the other project's decision back in this window.
      await expect(pager(page, CARDS.length - 1)).toBeVisible();
      if (evidence) await regionShot(page.locator("body"), join(evidence, "stack-after.png"));
    });

    await test.step("putting the shown card aside still works afterwards", async () => {
      await runFromSearch(app, page, "cards.minimize");
      // The focus keeps card-web-choice aside, so one more card makes two.
      await expect
        .poll(async () => Object.values(await putAside(page)).filter(Boolean).length)
        .toBe(2);
    });

    await test.step("Show every card in command search makes the same move", async () => {
      await runFromSearch(app, page, "cards.show-all");
      await expect.poll(() => putAside(page)).toEqual(backInFocus);
      await expect(litView(page)).toHaveAttribute("data-card-view", "stack");
    });
  } finally {
    await close();
  }
});
