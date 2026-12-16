import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { leaveSettings } from "./handoverCards";
import { launchApp } from "./launch";
import { resizeWindow, settled } from "./layout";
import { shownCard } from "./stack";
import { focusedRegion, regionAfter, runFromSearch } from "./windowKeys";

// The side switches, through the window: a side turned off leaves the window,
// F6 passes it by, a panel's own command brings it back, the choice survives a
// restart, and the card and the message box keep their widths throughout
// (INF-210, the captain's ask: "Something definitely broke in our build as it
// relates to widths when we switched off one of the sides"). The widths on
// every window size are checked in tests/browser/side-off-widths.test.tsx.

const TITLE = "Ship the rate limit fix today?";

function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const task = seedTask(tasks, {
    id: "task-sides",
    title: "Fix the rate limit on search",
    status: "idle",
  });
  new CardStore(db).upsert({
    id: "sides",
    title: TITLE,
    body: "<p>The search endpoint now refuses a burst above the limit.</p>",
    author: "crewmate",
    meta: "crewmate",
    taskId: task.id,
    priority: 20,
    status: "ready",
    actions: [
      { id: "yes", label: "Approve", default: true },
      { id: "no", label: "Not now" },
    ],
    createdAt: Date.now() - 600_000,
  });
  db.close();
}

/** An element's left and right edges; null while it takes no room. */
const edges = async (page: Page, selector: string) => {
  const box = await page.locator(selector).first().boundingBox();
  if (!box || box.width === 0) return null;
  return { left: Math.round(box.x), right: Math.round(box.x + box.width) };
};
const card = (page: Page) => edges(page, "[data-card-envelope]");
const prompt = (page: Page) => edges(page, "[data-prompt-dock]");
const rail = (page: Page, side: "left" | "right") => edges(page, `[data-rail="${side}"]`);
const widthOf = (box: { left: number; right: number } | null) => (box ? box.right - box.left : 0);

/** The parts of the window F6 lands on, one full turn of it. */
async function parts(app: ElectronApplication, page: Page): Promise<string[]> {
  const first = await regionAfter(app, page, await focusedRegion(page), "F6");
  const seen = [String(first)];
  let at = await regionAfter(app, page, first, "F6");
  while (at !== first && seen.length < 8) {
    seen.push(String(at));
    at = await regionAfter(app, page, at, "F6");
  }
  return seen;
}

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("turning a side off takes its rail out of the window and changes no width, until it is turned on again", async ({}) => {
  const userDataDir = scratchDir("infinitary-side-switches-");
  seed(userDataDir);
  let launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    let { app, page } = launched;
    await expect(shownCard(page, TITLE)).toBeVisible();
    await resizeWindow(app, page, { width: 1728, height: 1040 });
    await expect.poll(() => rail(page, "right")).not.toBeNull();
    await expect.poll(() => card(page)).not.toBeNull();
    const today = {
      card: await settled(page, () => card(page)),
      prompt: await prompt(page),
    };
    expect(await parts(app, page)).toContain("panel:now");

    // Right off: the rail leaves, and the card and the message box keep the
    // widths they had.
    await runFromSearch(app, page, "right-side.toggle");
    await expect.poll(() => rail(page, "right")).toBeNull();
    const wide = await settled(page, () => card(page));
    expect(widthOf(wide)).toBe(widthOf(today.card));
    expect(widthOf(await prompt(page))).toBe(widthOf(today.prompt));
    const without = await parts(app, page);
    expect(without).not.toContain("panel:now");
    expect(without).toContain("panel:activity");

    // The switch is kept through a restart.
    await launched.close();
    launched = await launchApp({ userDataDir, withMockProvider: true });
    ({ app, page } = launched);
    await expect(shownCard(page, TITLE)).toBeVisible();
    await resizeWindow(app, page, { width: 1728, height: 1040 });
    await expect.poll(() => card(page)).toEqual(wide);

    // A panel's own command turns its side back on: both on is today's layout.
    await runFromSearch(app, page, "panel:now/find");
    await expect.poll(() => rail(page, "right")).not.toBeNull();
    await expect.poll(() => card(page)).toEqual(today.card);
    await expect.poll(() => prompt(page)).toEqual(today.prompt);
    await page.keyboard.press("Escape");

    // Settings → Panels turns a side off too, and says so on its panels.
    await runFromSearch(app, page, "settings.panels");
    const left = page.getByRole("switch", { name: "Left side" });
    await expect(left).toBeChecked();
    await left.click();
    await expect(left).not.toBeChecked();
    await expect(page.locator('[data-panels-row="activity"]')).toContainText("Side off");
    await leaveSettings(page);
    await expect.poll(() => rail(page, "left")).toBeNull();
    expect(widthOf(await settled(page, () => card(page)))).toBe(widthOf(today.card));
    expect(widthOf(await prompt(page))).toBe(widthOf(today.prompt));
  } finally {
    await launched.close();
  }
});

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("with no cards, the message box keeps its width and its place with a side off", async ({}) => {
  const launched = await launchApp({
    userDataDir: scratchDir("infinitary-side-switches-empty-"),
    withMockProvider: true,
  });
  try {
    const { app, page } = launched;
    await resizeWindow(app, page, { width: 1728, height: 1040 });
    const placed = async () => {
      const box = await prompt(page);
      return box ? { left: box.left, width: widthOf(box) } : null;
    };
    await expect.poll(placed).not.toBeNull();
    const today = await placed();
    await runFromSearch(app, page, "right-side.toggle");
    await expect.poll(() => rail(page, "right")).toBeNull();
    // The left rail's panels are collapsed, which ask for no room, so nothing moves.
    expect(await placed()).toEqual(today);
  } finally {
    await launched.close();
  }
});
