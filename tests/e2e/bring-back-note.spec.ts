import { expect, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { cardRound, conversation, conversationTile } from "./lastTurn";
import { launchApp } from "./launch";
import {
  cardReply,
  cardThread,
  expectNoCard,
  noteDone,
  showCard,
  shownCard,
  stageAtRest,
} from "./stack";
import { pressKey, runFromSearch } from "./windowKeys";

/**
 * Bringing back a note closed with Got it (docs/composer.md, "Bringing back a
 * note"). The captain's words: "at the moment we cant seem to bring back notes
 * that we accidentally "Got it" on. we lose thread and maybe other things."
 * They chose both ways back: a revert icon beside the press for a minute, and
 * a button on the closed note with no time limit.
 */
const METER = "The meter reads kilowatt hours";
const PHOTOS = "The photos page loads in one step";
const ASKED = "Does the old meter send the same unit?";
const ANSWERED = "Yes, both meters send kilowatt hours.";
const THANKED = "Thanks, I will tell the electrician.";

test("a note closed with Got it comes back with its thread, from the revert icon, sent words or not, the command and the closed note", async () => {
  const home = scratchDir("bring-back-note-");
  const db = openDatabase(home);
  const tasks = new TaskService({ db, strict: true });
  const store = new CardStore(db);
  for (const [id, title, priority] of [
    ["meter", METER, 20],
    ["photos", PHOTOS, 10],
  ] as const) {
    seedTask(tasks, { id, title: `Check the ${id}`, status: "idle" });
    store.upsert({
      id: `card-${id}-read`,
      taskId: id,
      author: "crewmate",
      title,
      body: `<p>${title}, so the chart needs no change.</p>`,
      meta: "crew",
      status: "ready",
      priority,
      createdAt: Date.now(),
      actions: [],
    });
  }
  store.appendMessage({ cardId: "card-meter-read", who: "captain", text: ASKED });
  store.appendMessage({ cardId: "card-meter-read", who: "crewmate", text: ANSWERED });
  db.close();
  const app = await launchApp({ userDataDir: home, withMockProvider: true });
  const { page } = app;
  const revert = cardRound(page).locator("[data-bring-back]");
  const returned = async () => {
    await expect(shownCard(page, METER)).toBeVisible();
    // The closed copy, which has a thread of its own, is still leaving as the note arrives.
    await stageAtRest(page);
    await expect(cardThread(page, "card-meter-read")).toContainText(ASKED);
    await expect(cardThread(page, "card-meter-read")).toContainText(ANSWERED);
    await expect(cardReply(page).field).toBeEditable();
  };
  try {
    await test.step("the revert icon beside the press", async () => {
      await showCard(page, METER);
      await noteDone(page).click();
      await expectNoCard(page, METER);
      await expect(shownCard(page, PHOTOS)).toBeVisible();
      await expect(revert).toBeVisible();
      await expect(revert).toHaveAccessibleName(m.shellLastTurnBringBack());
      await revert.click();
      await returned();
      await expect(cardRound(page)).toContainText(m.shellLastTurnReverted());
      await expect(revert).toHaveCount(0);
    });

    await test.step("the revert icon on the row of words sent with the press", async () => {
      await cardReply(page).field.fill(THANKED);
      await noteDone(page).click();
      await expectNoCard(page, METER);
      await expect(shownCard(page, PHOTOS)).toBeVisible();
      await expect(cardRound(page)).toContainText(THANKED);
      await revert.click();
      await returned();
      await expect(cardThread(page, "card-meter-read")).toContainText(THANKED);
      await expect(revert).toHaveCount(0);
    });

    await test.step("Revert your last Got it from command search", async () => {
      await noteDone(page).click();
      await expectNoCard(page, METER);
      await runFromSearch(app.app, page, "cards.bring-back-note");
      await returned();
    });

    await test.step("the closed note's Bring back, opened from the Conversation", async () => {
      await noteDone(page).click();
      await expectNoCard(page, METER);
      await runFromSearch(app.app, page, "firstmate.reply");
      await expect(conversation(page).locator("[data-bring-back]")).toHaveCount(1);
      await pressKey(conversationTile(page).last(), "Enter");
      const bringBack = page.locator("[data-past-bring-back]");
      await expect(bringBack).toBeVisible();
      await bringBack.click();
      await returned();
      await expect(bringBack).toHaveCount(0);
    });
  } finally {
    await app.close();
  }
});
