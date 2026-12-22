import type { Page } from "@playwright/test";
import { ARROWS_KEY, type Arrows, QUEUED_LINES_KEY } from "../../src/panels/now/words";

/**
 * Saves the Tasks panel's arrows and queued rows into its own store slice, as
 * its Group tasks menu does; the panel hears the write and draws the list again.
 */
export async function chooseTasksRows(
  page: Page,
  choice: { dependencyArrows?: Arrows; queuedRows?: "one" | "two" },
): Promise<void> {
  const writes: [string, string][] = [];
  if (choice.dependencyArrows) writes.push([ARROWS_KEY, choice.dependencyArrows]);
  if (choice.queuedRows) writes.push([QUEUED_LINES_KEY, choice.queuedRows]);
  await page.evaluate(async (pairs) => {
    for (const [key, value] of pairs)
      await window.infinitary.plugins.db.request({ op: "set", extensionId: "now", key, value });
  }, writes);
}
