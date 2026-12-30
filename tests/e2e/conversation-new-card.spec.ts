import { expect, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { conversation } from "./lastTurn";
import { launchApp } from "./launch";
import { expectUpdateSeen, shownCard, stageAtRest, unreadBadge } from "./stack";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

const shown = {
  title: "The setup guide outline is ready",
  body: "The outline covers account setup.",
};
const unread = {
  title: "The setup guide now covers Linux",
  body: "The Linux setup steps are published.",
};

const cases = [
  { input: "click", selectedUnread: false },
  { input: "Enter", selectedUnread: false },
  { input: "click", selectedUnread: true },
  { input: "command search", selectedUnread: true },
] as const;

for (const { input, selectedUnread } of cases) {
  const origin = selectedUnread ? "selected in List" : "behind the read card";
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture signature.
  test(`${input} from Conversation opens the unread card ${origin}`, async ({}) => {
    const userDataDir = scratchDir("infinitary-conversation-new-card-");
    const db = openDatabase(userDataDir);
    try {
      const cards = new CardStore(db);
      const now = Date.now();
      for (const [index, note] of [shown, unread].entries()) {
        cards.upsert({
          id: `setup-guide-${index}`,
          title: note.title,
          body: `<p>${note.body}</p>`,
          author: "firstmate",
          meta: "firstmate",
          priority: 20,
          status: "ready",
          actions: [],
          createdAt: now - (2 - index) * 60_000,
        });
      }
    } finally {
      db.close();
    }

    const { app, page, close } = await launchApp({ userDataDir });
    try {
      await shownCard(page, shown.title).locator("[data-card-title]").click();
      await expectUpdateSeen(page, "setup-guide-0");
      const pager = page.locator("[data-card-pager-lane]");
      const views = pager.locator("[data-card-view-switch]");
      if (selectedUnread) {
        await views.hover();
        await views.getByRole("button", { name: m.uiCardListShow(), exact: true }).click();
        const list = page.locator("[data-card-list-resting]").getByRole("listbox");
        await pressKey(list, "ArrowDown");
        await expect(list.getByRole("option", { selected: true })).toContainText(unread.title);
        await expect(shownCard(page, unread.title)).toHaveCount(0);
      }
      const conversationView = views.getByRole("button", {
        name: m.shellConversationHeading(),
        exact: true,
      });
      await views.hover();
      await conversationView.click();
      await expect(conversation(page)).toBeVisible();
      await stageAtRest(page);
      const badgeWords = m.uiCardStackNew({ count: 1 });
      if (input === "click") {
        // The locator takes a plain count too, so a build that lost the press fails on the card, not on the button.
        await expect(unreadBadge(page)).toHaveAccessibleName(badgeWords);
        await unreadBadge(page).click();
      } else if (input === "Enter") {
        const button = pager.getByRole("button", { name: badgeWords, exact: true });
        await focusOn(conversationView);
        for (
          let i = 0;
          i < 16 &&
          !(await button.evaluateAll((nodes) =>
            nodes.some((node) => node === document.activeElement),
          ));
          i++
        ) {
          await page.keyboard.press("Tab");
        }
        await expect(button).toBeFocused();
        await page.keyboard.press("Enter");
      } else {
        await runFromSearch(app, page, "cards.next-new");
      }
      await expect(shownCard(page, unread.title)).toBeVisible();
      await expect(conversation(page)).toHaveCount(0);
    } finally {
      await close();
    }
  });
}
