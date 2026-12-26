import { expect, type Page, test } from "@playwright/test";
import { launchClaudeCrew } from "./claudeCrew";
import {
  CLAUDE_CREW_PROMPT_MARKER,
  CLAUDE_THREAD_QUESTION,
  MOCK_CLAUDE_THREAD_ANSWER,
} from "./crewScripts";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { pressRow, recordCard, taskKey } from "./rails";
import { SHOWN_ENTRY } from "./stack";
import { focusOn, pressWindowKey, untilFocused } from "./windowKeys";

/**
 * The thread beside a task's record (docs/task-card-tabs.md, "The thread
 * beside a record"). Intent: INF-1005, the captain's "a chat window like
 * normal card's thread panel on a task record card"; and INF-510, a record
 * holds its height, which the lines arriving beside it must not change.
 */

const TITLE = `count the rivets beside the record ${CLAUDE_CREW_PROMPT_MARKER}`;

const column = (page: Page) => page.locator(`${SHOWN_ENTRY} [data-record-thread]`);
const foldedLine = (page: Page) => page.locator(`${SHOWN_ENTRY} [data-record-thread-folded]`);

test("a started task's record talks to its crewmate in the thread beside it, folded and opened by keys", async () => {
  const launched = await launchClaudeCrew();
  try {
    const { app, page, mockProvider } = launched;
    const input = page.getByRole("textbox", { name: "Task prompt" });
    await expect(input).toBeEnabled({ timeout: 30_000 });
    await input.click();
    await input.fill(`${SPAWN_PROMPT_MARKER} ${TITLE}`);
    await input.press("Enter");
    await expect.poll(() => mockProvider?.heldRequests(), { timeout: 30_000 }).toBe(1);
    const key = await taskKey(page, TITLE);
    await pressRow(page, key);
    await expect(recordCard(page)).toBeVisible();
    // Open beside the record before anything is said (the captain's choice).
    await expect(column(page)).toBeVisible();

    const field = column(page).getByRole("textbox");
    const surface = page.locator(`${SHOWN_ENTRY} [data-card-surface]`);
    const height = () => surface.evaluate((node) => (node as HTMLElement).offsetHeight);
    const before = await height();
    await test.step("a line sent from its box stands in the thread, and the crewmate's answer follows it", async () => {
      await focusOn(field);
      // Longer than the record is tall, so a thread that sized the card would grow it.
      await field.fill(`${CLAUDE_THREAD_QUESTION}${"\nand the next one".repeat(60)}`);
      await page.keyboard.press("Enter");
      await expect(field).toHaveValue("");
      await expect(column(page)).toContainText(CLAUDE_THREAD_QUESTION);
      mockProvider?.releaseHeldCrew();
      await expect(column(page)).toContainText(MOCK_CLAUDE_THREAD_ANSWER, { timeout: 30_000 });
      expect(await height(), "the thread scrolls inside the record's height").toBe(before);
    });

    await test.step("Command-backslash folds it to its newest line and opens it again", async () => {
      await pressWindowKey(app, "\\", ["meta"]);
      await expect(column(page)).toHaveCount(0);
      await expect(foldedLine(page)).toContainText(MOCK_CLAUDE_THREAD_ANSWER);
      await pressWindowKey(app, "\\", ["meta"]);
      await expect(column(page)).toContainText(MOCK_CLAUDE_THREAD_ANSWER);
    });

    await test.step("Shift-Command-L opens a folded thread with the caret in its box", async () => {
      await pressWindowKey(app, "\\", ["meta"]);
      await expect(column(page)).toHaveCount(0);
      await pressWindowKey(app, "l", ["meta", "shift"]);
      await untilFocused(column(page).getByRole("textbox"));
    });
  } finally {
    await launched.close();
  }
});
