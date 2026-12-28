import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import Database from "better-sqlite3";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { scratchDir } from "../helpers/scratchDirs";
import { type WrittenMark, writeMarks } from "./advocateFixtures";
import { bodyIn, cardBody } from "./frames";
import { launchApp } from "./launch";
import { settingRow, settingsGone } from "./settings";
import { expectNoCard, showCard, shownEntry, stageAtRest } from "./stack";

/**
 * The advocate's mark, end to end (docs/card-authoring.md, "The advocate's mark"), as its approved
 * plan asks: one switch in Settings → Appearance that the guessing program reads too, a mark on the
 * guessed choices of the exact version shown, nothing from a bad file, nothing moved by a guess
 * that lands late, and an answer that stays the captain's alone.
 * - Data: a first mate's card revised once before launch, the marks file as the program that
 *   guesses replaces it, and the scripted first mate that reads the answer.
 * - Completion signals: the marks drawn on the card, the settings row an outside reader finds in
 *   the database file, the provider's request with the answer, and the past card.
 * - Platform prerequisites and shared resources: none; the test owns its data folder.
 */

const CARD_ID = "card-search-release";
const TITLE = "Plan the search page's first release";
const BODY = `<fieldset><legend>What does the first release search?</legend>
  <label><input type="radio" name="scope" value="titles" data-inf-current required> Titles only</label>
  <label><input type="radio" name="scope" value="both" data-inf-recommended required> Titles and the whole text of every page, with its headings first</label>
  <label><input type="radio" name="scope" value="other" data-inf-write-in required> Something else</label></fieldset>
  <fieldset><legend>How are results ranked?</legend>
  <label><input type="radio" name="rank" value="words" data-inf-current required> By matching words</label>
  <label><input type="radio" name="rank" value="recent" data-inf-recommended required> Newest first</label>
  <label><input type="radio" name="rank" value="other" data-inf-write-in required> Something else</label>
  <table data-inf-tradeoff><tr><td></td><th>Useful first result</th><th>Easy to explain</th></tr>
  <tr data-inf-option="words"><td>By words</td><td data-inf-level="high">On topic</td><td data-inf-level="high">One rule</td></tr>
  <tr data-inf-option="recent"><td>Newest</td><td data-inf-level="low">Off topic</td><td data-inf-level="high">One rule</td></tr></table></fieldset>`;

/** The settings row as a program outside the app reads it. */
function savedSwitch(userDataDir: string): unknown {
  const db = new Database(join(userDataDir, "firstmate.db"), { readonly: true });
  try {
    return db.prepare("SELECT value FROM settings WHERE key = 'advocate-guess'").pluck().get();
  } finally {
    db.close();
  }
}

async function turnSwitch(page: Page, on: boolean): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  const toggle = settingRow(page, "advocate-guess").getByRole("switch", {
    name: "Advocate's guess",
    exact: true,
  });
  await expect(toggle).toBeChecked({ checked: !on });
  await toggle.press("Space");
  await expect(toggle).toBeChecked({ checked: on });
  await page.keyboard.press("Escape");
  await settingsGone(page);
}

test("the advocate's guess shows behind its switch, on the version it was made for, and never answers", async () => {
  const userDataDir = scratchDir("infinitary-advocate-guess-");
  const db = openDatabase(userDataDir);
  const store = new CardStore(db);
  const card = {
    id: CARD_ID,
    title: TITLE,
    author: "firstmate" as const,
    priority: 50,
    meta: "firstmate",
    status: "ready" as const,
    createdAt: Date.now(),
    actions: [
      { id: "later", label: "Not now", variant: "secondary" as const },
      { id: "go", label: "Approve and build", default: true, variant: "primary" as const },
    ],
  };
  const offer = () => {
    const offerId = store.list().find((one) => one.id === CARD_ID)?.offerId;
    if (!offerId) throw new Error("The card has no version");
    return offerId;
  };
  store.upsert({ ...card, body: "<p>The first draft of this plan.</p>" });
  const older = offer();
  store.upsert({ ...card, body: BODY });
  const shown = offer();
  db.close();
  expect(shown).not.toBe(older);

  const mark = (offer_id: string, change: Partial<WrittenMark> = {}): WrittenMark => ({
    card_id: CARD_ID,
    offer_id,
    percent: 86,
    not_sure: false,
    fields: [
      { field: "scope", value: "both" },
      { field: "rank", value: "recent" },
    ],
    action: "go",
    ...change,
  });
  writeMarks(userDataDir, [mark(older), mark(shown)]);

  const launched = await launchApp({ userDataDir, withMockProvider: true });
  const { page, mockProvider } = launched;
  try {
    await showCard(page, TITLE);
    const frame = cardBody(page, TITLE);
    const inRows = frame.locator("label [data-inf-advocate]");
    const onChart = frame.locator("[data-inf-tradeoff-pick] [data-inf-advocate]");
    const rooms = frame.locator("[data-inf-advocate-room]");
    const onButton = shownEntry(page).locator("button [data-advocate-mark]");

    // Off, as it starts: a guess already in the file draws nothing and keeps no room.
    await expect(frame.locator('input[value="both"]')).toBeAttached();
    await expect(rooms).toHaveCount(0);
    await expect(onButton).toHaveCount(0);
    expect(savedSwitch(userDataDir)).toBeUndefined();

    await turnSwitch(page, true);
    expect(savedSwitch(userDataDir)).toBe("true");
    await expect(inRows).toHaveCount(2);
    await expect(inRows.first()).toHaveAttribute("title", "Your advocate's guess, 86% sure");
    await expect(frame.locator("label [data-inf-advocate-percent]")).toHaveCount(1);
    await expect(onChart).toHaveCount(1);
    await expect(onButton).toHaveAttribute("title", "Your advocate's guess");

    // A file with nothing for this version, or one it cannot read, draws nothing.
    writeMarks(userDataDir, [mark(older)]);
    await expect(inRows).toHaveCount(0);
    await expect(onButton).toHaveCount(0);
    writeMarks(userDataDir, [mark(shown)]);
    await expect(inRows).toHaveCount(2);
    writeMarks(userDataDir, {
      text: JSON.stringify({ version: 1, marks: [mark(shown)] }).slice(0, 90),
    });
    await expect(inRows).toHaveCount(0);

    // A guess that lands while the card is open moves no part of it.
    await stageAtRest(page);
    const boxes = async () => [
      await frame.locator("body").evaluate((body) =>
        [...body.querySelectorAll("*:not([data-inf-advocate-room])")].map((part) => {
          const { x, y, width, height } = part.getBoundingClientRect();
          return [part.tagName, x, y, width, height].join(" ");
        }),
      ),
      await shownEntry(page)
        .locator("button")
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const { x, y, width, height } = button.getBoundingClientRect();
            return [x, y, width, height].join(" ");
          }),
        ),
    ];
    const before = await boxes();
    writeMarks(userDataDir, [mark(older), mark(shown, { percent: 52, not_sure: true })]);
    await expect(inRows.first()).toHaveAttribute("title", "Your advocate's guess, 52%, not sure");
    await expect(onButton).toHaveAttribute("data-advocate-mark", "not-sure");
    expect(await boxes()).toEqual(before);

    // The captain answers against the guess; what reaches the first mate is their pick alone.
    await expect(frame.locator("input:checked")).toHaveCount(0);
    for (const value of ["titles", "words"])
      await frame.locator(`input[value="${value}"]`).evaluate((input: HTMLInputElement) => {
        input.click();
      });
    await shownEntry(page).locator("button", { hasText: "Approve and build" }).click();
    await expectNoCard(page, TITLE);
    const served = () => (mockProvider?.requestBodies() ?? []).join("\n");
    await expect.poll(served, { timeout: 30_000 }).toContain("Titles only");
    expect(served()).toContain("By matching words");
    expect(served()).not.toMatch(/advocate's guess|52%/i);

    // Among past cards the mark stays beside the choice made, until the switch goes off.
    await page.evaluate((id) => window.infinitary.cards.showPast(id), CARD_ID);
    const past = page.locator(`[data-past-card="${CARD_ID}"]`);
    await expect(past).toBeVisible();
    await expect(bodyIn(past).locator('input[value="titles"]')).toBeChecked();
    const pastMark = bodyIn(past).locator('label:has(input[value="both"]) [data-inf-advocate]');
    await expect(pastMark).toHaveAttribute("title", "Your advocate's guess, 52%, not sure");
    await expect(onButton).toHaveCount(1);
    await turnSwitch(page, false);
    expect(savedSwitch(userDataDir)).toBeUndefined();
    await expect(bodyIn(past).locator("[data-inf-advocate-room]")).toHaveCount(0);
    await expect(onButton).toHaveCount(0);
  } finally {
    await launched.close();
  }
});
