import { expect, test } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { GROUP_ASK } from "../../src/panels/now/words";
import { panelCommandId } from "../../src/shared/keyboard";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { expandDock, nowFrame, openGroup } from "./rails";
import { runFromSearch } from "./windowKeys";

/**
 * The Tasks panel's Order choice (INF-839, the captain's pick "An Order
 * choice in the Group tasks menu: one choice for every list"), from the
 * keyboard: Tasks starts at Newest first, Queued included; Group tasks opens
 * on the grouping, ↓ reaches Oldest first under the grouping's choices and
 * Enter picks it, which closes the menu and lists Queued and Backlog oldest
 * filed first; a restart keeps the choice.
 *
 * Data: one project-less backlog of three tasks on request and three queued
 * tasks blocked by the first, so none starts; all at one priority, filed a
 * second apart in key order.
 * Completion: each group's rows in the order the panel draws them, the
 * menu's ticked choice and the menu closing.
 * Platforms: any; no Mac-only part. Shared resources: none beyond the app.
 */

function seeded(): string {
  const userDataDir = scratchDir("infinitary-now-order-");
  const db = openDatabase(userDataDir);
  let clock = Date.now() - 60_000;
  const tasks = new TaskService({ db, strict: true, now: () => clock });
  const seed = (id: string, title: string, queued: boolean) => {
    clock += 1_000;
    seedTask(tasks, {
      id,
      title,
      intent: { goal: `${title}.`, userWords: `${title}.` },
      startPolicy: queued ? "when-ready" : "on-request",
      status: "queued",
      createdAt: clock,
      ...(queued ? { blockedBy: ["or-1"] } : {}),
    });
  };
  seed("or-1", "Translate the pricing page", false);
  seed("or-2", "Add a dark theme to the docs", false);
  seed("or-3", "Audit the contact form", false);
  seed("or-4", "Write the launch blog post", true);
  seed("or-5", "Refresh the team page", true);
  seed("or-6", "Publish the pricing page", true);
  db.close();
  return userDataDir;
}

test("Order in Group tasks lists Queued and Backlog newest or oldest first, by keys", async () => {
  test.setTimeout(240_000);
  const options = { userDataDir: seeded(), withMockProvider: true };
  let launched = await launchApp(options);
  try {
    let { app, page } = launched;
    const list = () => nowFrame(page);
    const rowsIn = (group: string) =>
      list()
        .locator(`[data-now-group="${group}"] [data-now-row]`)
        .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-now-row")));
    const menu = () => list().locator('[role="menu"]');
    const choice = (name: string) => menu().getByRole("menuitemradio", { name, exact: true });

    await expandDock(page, "now");
    await openGroup(page, "backlog");

    await test.step("Tasks starts at Newest first, Queued included", async () => {
      await expect.poll(() => rowsIn("backlog")).toEqual(["or-3", "or-2", "or-1"]);
      await expect.poll(() => rowsIn("queued")).toEqual(["or-6", "or-5", "or-4"]);
    });

    await test.step("Group tasks: ↓ reaches Oldest first and Enter picks it", async () => {
      await runFromSearch(app, page, panelCommandId("now", GROUP_ASK));
      await expect(menu()).toBeVisible();
      await expect(choice("By status")).toBeFocused();
      await expect(choice("Newest first")).toHaveAttribute("aria-checked", "true");
      // By tag, By priority, then the Order's two choices after a separator.
      for (let step = 0; step < 4; step += 1) await page.keyboard.press("ArrowDown");
      await expect(choice("Oldest first")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(menu()).toHaveCount(0);
      await expect.poll(() => rowsIn("backlog")).toEqual(["or-1", "or-2", "or-3"]);
      await expect.poll(() => rowsIn("queued")).toEqual(["or-4", "or-5", "or-6"]);
    });

    await test.step("a restart keeps Oldest first", async () => {
      await launched.close();
      launched = await launchApp(options);
      ({ app, page } = launched);
      await expandDock(page, "now");
      await openGroup(page, "backlog");
      await expect.poll(() => rowsIn("backlog")).toEqual(["or-1", "or-2", "or-3"]);
      await expect.poll(() => rowsIn("queued")).toEqual(["or-4", "or-5", "or-6"]);
      await runFromSearch(app, page, panelCommandId("now", GROUP_ASK));
      await expect(choice("Oldest first")).toHaveAttribute("aria-checked", "true");
      await expect(choice("Newest first")).toHaveAttribute("aria-checked", "false");
    });
  } finally {
    await launched.close();
  }
});
