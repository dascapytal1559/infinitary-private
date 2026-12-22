import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { leaveSettings } from "./handoverCards";
import { launchApp } from "./launch";
import { resizeWindow, settled } from "./layout";
import { shownCard } from "./stack";
import { runFromSearch } from "./windowKeys";

// A side with every panel hidden, through the window (Kun's design pass, row
// 47: "a side with every panel hidden gives its room to the stage"): the
// person hides each panel by its own switch in Settings -> Panels, the side's
// rail leaves, the card stands in the middle of the room the other side leaves,
// and the card and the message box keep their widths throughout (INF-210, the
// captain's ask: "Something definitely broke in our build as it relates to
// widths when we switched off one of the sides"). The widths on every window
// size are checked in tests/browser/side-off-widths.test.tsx.

const TITLE = "Ship the rate limit fix today?";

/** One task, so the Tasks panel shows on the right rail, and, unless left out, a card on it. */
function seed(userDataDir: string, { card = true } = {}): void {
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const task = seedTask(tasks, {
    id: "task-sides",
    title: "Fix the rate limit on search",
    status: "idle",
  });
  if (!card) {
    db.close();
    return;
  }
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

const WINDOW = { width: 1728, height: 1040 };

/** Settings -> Panels: switch every panel on one side to hidden, or the first back on. */
async function panelSwitches(page: Page, side: "left" | "right", to: "hidden" | "one shown") {
  const switches = page.locator(`[data-panels-rail="${side}"] [data-panels-group] [role="switch"]`);
  await expect(switches.first()).toBeVisible();
  if (to === "one shown") {
    await switches.first().click();
    await expect(switches.first()).toBeChecked();
    return;
  }
  for (let i = 0; i < (await switches.count()); i++) {
    const one = switches.nth(i);
    if ((await one.getAttribute("aria-checked")) === "true") await one.click();
    await expect(one).not.toBeChecked();
  }
}

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("hiding every panel on a side gives its room to the stage and changes no width, until a panel shows again", async ({}) => {
  const userDataDir = scratchDir("infinitary-side-switches-");
  seed(userDataDir);
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { app, page } = launched;
    await expect(shownCard(page, TITLE)).toBeVisible();
    await resizeWindow(app, page, WINDOW);
    // Tasks open on the right: with both sides showing panels the card stays
    // in the middle of the window, as upstream places it.
    await runFromSearch(app, page, "panel:now/find");
    await page.keyboard.press("Escape");
    await expect.poll(() => rail(page, "right")).not.toBeNull();
    await expect.poll(() => card(page)).not.toBeNull();
    const today = {
      card: await settled(page, () => card(page)),
      prompt: await prompt(page),
    };
    const middle = (box: { left: number; right: number } | null) =>
      box ? (box.left + box.right) / 2 : Number.NaN;
    expect(middle(today.card)).toBeCloseTo(WINDOW.width / 2, 0);

    // Every left panel hidden by its own switch: the left rail leaves, and the
    // card moves to the middle of the room left of the Tasks rail, at its width.
    await runFromSearch(app, page, "settings.panels");
    await panelSwitches(page, "left", "hidden");
    await leaveSettings(page);
    await expect.poll(() => rail(page, "left")).toBeNull();
    const right = await rail(page, "right");
    const moved = await settled(page, () => card(page));
    expect(widthOf(moved)).toBe(widthOf(today.card));
    expect(middle(moved)).toBeCloseTo((right?.left ?? 0) / 2, 0);
    expect(widthOf(await prompt(page))).toBe(widthOf(today.prompt));

    // One left panel shown again: both sides show panels, and the window is
    // as it was.
    await runFromSearch(app, page, "settings.panels");
    await panelSwitches(page, "left", "one shown");
    await leaveSettings(page);
    await expect.poll(() => rail(page, "left")).not.toBeNull();
    await expect.poll(() => card(page)).toEqual(today.card);
    await expect.poll(() => prompt(page)).toEqual(today.prompt);
  } finally {
    await launched.close();
  }
});

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("with no cards, the message box keeps its width and its place with every panel on a side hidden", async ({}) => {
  const userDataDir = scratchDir("infinitary-side-switches-empty-");
  seed(userDataDir, { card: false });
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { app, page } = launched;
    await resizeWindow(app, page, WINDOW);
    const placed = async () => {
      const box = await prompt(page);
      return box ? { left: box.left, width: widthOf(box) } : null;
    };
    await expect.poll(placed).not.toBeNull();
    await expect.poll(() => rail(page, "right")).not.toBeNull();
    const today = await settled(page, placed);
    await runFromSearch(app, page, "settings.panels");
    await panelSwitches(page, "right", "hidden");
    await leaveSettings(page);
    await expect.poll(() => rail(page, "right")).toBeNull();
    // Tasks was collapsed, which asks for no room, and the left rail asks none
    // either, so nothing moves.
    expect(await settled(page, placed)).toEqual(today);
  } finally {
    await launched.close();
  }
});
