import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { leaveSettings } from "./handoverCards";
import { launchApp } from "./launch";
import { resizeWindow, settled, tokenPx } from "./layout";
import { shownCard } from "./stack";
import { focusedRegion, regionAfter, runFromSearch } from "./windowKeys";

// The side switches, through the window (the captain's ask: "turn off a side
// and reclaim the space, thereby allowing the cards to span more to the
// right, for example, as well as the input box to align closer on the
// right"): the card and the message box take the room, F6 passes the side
// by, a panel's own command brings its side back, the choice survives a
// restart, and both switches on give today's layout again.
// sides.test.ts checks the widths across every window width.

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
/** The card and the message box with both edges level, else null. */
const level = async (page: Page) => {
  const [above, below] = [await card(page), await prompt(page)];
  return above && below && above.left === below.left && above.right === below.right ? above : null;
};
const widthOf = (box: { left: number; right: number } | null) => (box ? box.right - box.left : 0);
const windowWidth = (page: Page) => page.evaluate(() => window.innerWidth);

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
test("turning a side off gives its room to the card and the message box, until it is turned on again", async ({}) => {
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
      right: await rail(page, "right"),
    };
    expect(await parts(app, page)).toContain("panel:now");

    // Right off: the card reaches into the right rail's place, stays clear of
    // the left one, and the message box stands level with it.
    await runFromSearch(app, page, "right-side.toggle");
    await expect.poll(() => rail(page, "right")).toBeNull();
    await expect.poll(async () => widthOf(await level(page))).toBeGreaterThan(widthOf(today.card));
    const wide = await settled(page, () => level(page));
    const leftRail = await rail(page, "left");
    expect(wide?.right).toBeGreaterThan(today.right?.left ?? Number.POSITIVE_INFINITY);
    expect(wide?.right).toBeLessThanOrEqual(await windowWidth(page));
    expect(wide?.left).toBeGreaterThanOrEqual(leftRail?.right ?? Number.POSITIVE_INFINITY);
    const without = await parts(app, page);
    expect(without).not.toContain("panel:now");
    expect(without).toContain("panel:activity");

    // The switch is kept through a restart.
    await launched.close();
    launched = await launchApp({ userDataDir, withMockProvider: true });
    ({ app, page } = launched);
    await expect(shownCard(page, TITLE)).toBeVisible();
    await resizeWindow(app, page, { width: 1728, height: 1040 });
    await expect.poll(() => level(page)).toEqual(wide);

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
    await expect.poll(async () => widthOf(await level(page))).toBeGreaterThan(widthOf(today.card));
    const fromRight = await settled(page, () => level(page));
    const rightRail = await rail(page, "right");
    expect(fromRight?.left).toBeLessThan(leftRail?.right ?? 0);
    expect(fromRight?.left).toBeGreaterThanOrEqual(0);
    expect(fromRight?.right).toBeLessThanOrEqual(rightRail?.left ?? 0);
  } finally {
    await launched.close();
  }
});

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("with no cards, the message box stands in the middle of the room left", async ({}) => {
  const launched = await launchApp({
    userDataDir: scratchDir("infinitary-side-switches-empty-"),
    withMockProvider: true,
  });
  try {
    const { app, page } = launched;
    await resizeWindow(app, page, { width: 1728, height: 1040 });
    const middle = async () => {
      const box = await prompt(page);
      return box ? Math.round((box.left + box.right) / 2) : null;
    };
    await expect.poll(middle).toBe(Math.round((await windowWidth(page)) / 2));
    const width = widthOf(await prompt(page));
    await runFromSearch(app, page, "right-side.toggle");
    // The room left is the window less the left rail.
    const roomLeft = await tokenPx(page, "--rail-width");
    await expect.poll(middle).toBe(Math.round((roomLeft + (await windowWidth(page))) / 2));
    expect(widthOf(await prompt(page))).toBe(width);
  } finally {
    await launched.close();
  }
});
