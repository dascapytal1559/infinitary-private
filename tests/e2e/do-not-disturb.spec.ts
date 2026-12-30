import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import type { Card } from "../../src/shared/cards";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { askFirstmate, mateBubble } from "./lastTurn";
import { launchApp } from "./launch";
import { type Rect, settled } from "./layout";
import { promptInput } from "./prompt";
import {
  BACKUP_ASK,
  BACKUP_TITLE,
  doNotDisturb,
  SHOP_ASK,
  SHOP_TITLE,
  TRIPS_ANSWER,
  TRIPS_ASK,
} from "./scenarios/doNotDisturb";
import {
  cardScroller,
  clickInBody,
  pagerAt,
  showCard,
  shownCard,
  shownEntry,
  stageAtRest,
} from "./stack";
import { pressKey, pressWindowKey, runFromSearch } from "./windowKeys";

// The captain's ask (INF-1341): "when you're looking at a card really
// intently, you could just press a button ... the background fades away, and
// if you get a new card it won't show unless it's urgent. Like there's no
// indicator that new cards have come up". Their later words: "we're just
// allowing talk to first mate at the bottom. We're removing the top as well."

const READ = "Choose how the travel page shows its photos";
const OTHER = "The recipe search finds ingredients";

function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  const store = new CardStore(db);
  const card = (id: string, title: string, priority: number, body: string): Card => ({
    id,
    author: "firstmate",
    meta: "firstmate",
    priority,
    title,
    body,
    status: "ready",
    createdAt: Date.now(),
    actions: [{ id: "go", label: "Use this", variant: "primary", default: true }],
  });
  store.upsert(
    card(
      "read",
      READ,
      30,
      `<fieldset><legend>Which layout should the page use?</legend>` +
        `<label><input type="radio" name="layout" value="trip"> Group by trip</label>` +
        `<label><input type="radio" name="layout" value="wall"> One long wall</label></fieldset>` +
        Array.from(
          { length: 60 },
          (_, n) => `<p>Trip ${n + 1} opens in 1.4 s grouped, and in 6.2 s on one long wall.</p>`,
        ).join(""),
    ),
  );
  store.upsert(card("other", OTHER, 10, "<p>Typing an ingredient lists its recipes.</p>"));
  db.close();
}

const quiet = (page: Page) => page.locator("html[data-do-not-disturb]");
const moon = (page: Page) => shownEntry(page).locator("[data-card-do-not-disturb]");
const readingPlace = (page: Page) => cardScroller(page).evaluate((body) => body.scrollTop);
const cardBox = (page: Page): Promise<Rect> =>
  settled(page, () => shownEntry(page).evaluate((card) => card.getBoundingClientRect().toJSON()));
const savedTitles = (page: Page) =>
  page.evaluate(async () =>
    (await window.infinitary.cards.list()).map((card: { title: string }) => card.title),
  );

async function expectQuiet(page: Page): Promise<void> {
  await expect(quiet(page)).toHaveCount(1);
  await expect(page.locator("[data-topbar]")).toBeHidden();
  await expect(page.locator("[data-card-pager]")).toBeHidden();
  await expect(page.locator("[data-card-new]")).toBeHidden();
  for (const rail of await page.locator("[data-rail]").all()) await expect(rail).toBeHidden();
  await expect(promptInput(page)).toBeVisible();
}

test("do not disturb keeps the read card alone while ordinary cards wait, and lets an urgent one through", async () => {
  test.setTimeout(120_000);
  const userDataDir = scratchDir("infinitary-do-not-disturb-");
  seed(userDataDir);
  const launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    scenarios: [doNotDisturb],
  });
  try {
    const { app, page } = launched;
    await showCard(page, READ);
    await expect(pagerAt(page, 1, 2)).toBeVisible();
    await expect(page.locator("[data-card-new]")).toHaveText("1 new");
    await clickInBody(cardBody(page, READ).getByLabel("One long wall"));
    const usual = await cardBox(page);

    await pressWindowKey(app, "d", ["meta", "shift"]);
    await expectQuiet(page);
    await expect(moon(page)).toBeFocused();
    const wide = await cardBox(page);
    expect(wide.height).toBeGreaterThan(usual.height);

    await cardScroller(page).evaluate((body) => body.scrollTo(0, 600));
    await expect.poll(() => readingPlace(page)).toBe(600);

    // Asking keeps the quiet: the answer comes above the message box, over the same place.
    await askFirstmate(page, TRIPS_ASK);
    await expect(mateBubble(page)).toContainText(TRIPS_ANSWER);
    await expectQuiet(page);
    await expect(shownCard(page, READ)).toBeVisible();
    expect(await readingPlace(page)).toBe(600);

    // An ordinary card is saved, and nothing on screen says so.
    const before = await cardBox(page);
    await askFirstmate(page, BACKUP_ASK);
    await expect.poll(() => savedTitles(page)).toContain(BACKUP_TITLE);
    await stageAtRest(page);
    await expectQuiet(page);
    await expect(shownCard(page, READ)).toBeVisible();
    expect(await cardBox(page)).toEqual(before);
    expect(await readingPlace(page)).toBe(600);

    // An urgent one takes the front, and answering it gives the read card back.
    await askFirstmate(page, SHOP_ASK);
    await expect(shownCard(page, SHOP_TITLE)).toBeVisible();
    await expectQuiet(page);
    await shownEntry(page).getByRole("button", { name: "Pause payments" }).click();
    await expect(shownCard(page, READ)).toBeVisible();
    await stageAtRest(page);
    await expectQuiet(page);
    await expect.poll(() => readingPlace(page)).toBe(600);
    await expect(cardBody(page, READ).getByLabel("One long wall")).toBeChecked();

    // Esc gives the usual size back, and the held card joins as new in the same step.
    await pressKey(moon(page), "Escape");
    await expect(quiet(page)).toHaveCount(0);
    await expect(shownCard(page, READ)).toBeVisible();
    await expect(page.locator("[data-topbar]")).toBeVisible();
    await expect(page.locator('[data-card-pager][data-pager-count="3"]')).toBeVisible();
    await expect(page.locator("[data-card-new]")).toHaveText("2 new");
    await expect(
      shownEntry(page).getByRole("button", { name: MAXIMIZE_LABEL, exact: true }),
    ).toBeVisible();
    expect((await cardBox(page)).height).toBeLessThan(wide.height);
  } finally {
    await launched.close();
  }
});

test("do not disturb ends on the moon, on paging and with the app", async () => {
  test.setTimeout(120_000);
  const userDataDir = scratchDir("infinitary-do-not-disturb-ends-");
  seed(userDataDir);
  const first = await launchApp({ userDataDir });
  try {
    const { app, page } = first;
    await showCard(page, READ);
    await moon(page).click();
    await expectQuiet(page);
    await moon(page).click();
    await expect(quiet(page)).toHaveCount(0);
    await expect(pagerAt(page, 1, 2)).toBeVisible();

    await runFromSearch(app, page, "cards.do-not-disturb");
    await expectQuiet(page);
    await pressWindowKey(app, "]", ["meta", "shift"]);
    await expect(shownCard(page, OTHER)).toBeVisible();
    await expect(quiet(page)).toHaveCount(0);
    await expect(pagerAt(page, 2, 2)).toBeVisible();

    await moon(page).click();
    await expectQuiet(page);
  } finally {
    await first.close();
  }
  const again = await launchApp({ userDataDir });
  try {
    await expect(shownEntry(again.page)).toBeVisible();
    await expect(quiet(again.page)).toHaveCount(0);
    await expect(again.page.locator('[data-card-pager][data-pager-count="2"]')).toBeVisible();
  } finally {
    await again.close();
  }
});
