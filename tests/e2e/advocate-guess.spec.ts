import { expect, type Page, test } from "@playwright/test";
import { type WrittenMark, writeMarks } from "./advocateFixtures";
import { waitForFirstmateIdle } from "./crew";
import { bodyIn, cardBody } from "./frames";
import { askFirstmate } from "./lastTurn";
import { launchApp } from "./launch";
import { sinceLastUser } from "./providerRequest";
import { readSavedData } from "./savedData";
import {
  advocateGuess,
  GUESSED_CARD_ID,
  GUESSED_CARD_LEADS,
  GUESSED_CARD_PROMPT,
  GUESSED_CARD_READ_PROMPT,
  GUESSED_CARD_TITLE,
} from "./scenarios/advocateGuess";
import { settingRow, settingsGone } from "./settings";
import { expectNoCard, showCard, shownEntry, stageAtRest } from "./stack";

/**
 * The advocate's mark, end to end (docs/card-authoring.md, "The advocate's mark"), as its approved
 * plan asks: one switch in Settings → Appearance that the guessing program reads too, a mark on the
 * guessed choices of the exact version shown, nothing from a bad file, nothing moved by a guess
 * that lands late, and an answer that stays the captain's alone.
 * - Data: a card the scripted first mate puts up, rewrites and reads back once answered, and the
 *   marks file as the program that guesses replaces it.
 * - Completion signals: the marks drawn on the card, the settings row an outside reader finds in
 *   the database file, the provider's request with the answer, and the past card.
 * - Platform prerequisites and shared resources: none; the test owns its data folder.
 */

/** The settings row as a program outside the app reads it. */
function savedSwitch(userDataDir: string): unknown {
  return readSavedData(userDataDir, (db) =>
    db.prepare("SELECT value FROM settings WHERE key = 'advocate-guess'").pluck().get(),
  );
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
  const mark = (offer_id: string, change: Partial<WrittenMark> = {}): WrittenMark => ({
    card_id: GUESSED_CARD_ID,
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
  const launched = await launchApp({ withMockProvider: true, scenarios: [advocateGuess] });
  const { page, mockProvider, userDataDir } = launched;
  const put = async (version: keyof typeof GUESSED_CARD_LEADS) => {
    await askFirstmate(page, `${GUESSED_CARD_PROMPT}${version}`);
    await showCard(page, GUESSED_CARD_TITLE);
    await expect(frame.getByText(GUESSED_CARD_LEADS[version], { exact: true })).toBeVisible();
    const offerId = await page.evaluate(
      async (id) => (await window.infinitary.cards.list()).find((card) => card.id === id)?.offerId,
      GUESSED_CARD_ID,
    );
    if (!offerId) throw new Error("The card has no version");
    return offerId;
  };
  const frame = cardBody(page, GUESSED_CARD_TITLE);
  try {
    const older = await put(1);
    writeMarks(userDataDir, [mark(older)]);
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
    await expect(inRows.first()).toHaveAttribute("aria-label", "Your advocate's guess, 86% sure");
    await expect(frame.locator("label [data-inf-advocate-percent]")).toHaveCount(1);
    await expect(onChart).toHaveCount(1);
    await expect(onButton).toHaveCount(1);
    await expect(
      shownEntry(page).locator("button", { hasText: "Approve and build" }),
    ).toHaveAccessibleDescription(/Your advocate's guess$/);

    // The first mate rewrites the card: the guess was made for the version before, so it goes.
    const shown = await put(2);
    expect(shown).not.toBe(older);
    await expect(rooms.first()).toBeAttached();
    await expect(inRows).toHaveCount(0);
    await expect(onButton).toHaveCount(0);
    writeMarks(userDataDir, [mark(older), mark(shown)]);
    await expect(inRows).toHaveCount(2);
    // A file it cannot read draws nothing.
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
    await expect(inRows.first()).toHaveAttribute(
      "aria-label",
      "Your advocate's guess, 52%, not sure",
    );
    await expect(onButton).toHaveAttribute("data-advocate-mark", "not-sure");
    expect(await boxes()).toEqual(before);

    // The captain answers against the guess; what reaches the first mate is their pick alone.
    await expect(frame.locator("input:checked")).toHaveCount(0);
    for (const value of ["titles", "words"])
      await frame.locator(`input[value="${value}"]`).evaluate((input: HTMLInputElement) => {
        input.click();
      });
    await shownEntry(page).locator("button", { hasText: "Approve and build" }).click();
    await expectNoCard(page, GUESSED_CARD_TITLE);
    const served = () => mockProvider?.requestBodies() ?? [];
    const choice = `Approve and build\\nChoice on card \\"${GUESSED_CARD_TITLE}\\"`;
    const answer = () => {
      const body = served().find((request) => request.includes(choice)) ?? "";
      return body.slice(body.lastIndexOf(choice));
    };
    await expect.poll(answer, { timeout: 30_000 }).toContain("Titles only");
    expect(answer()).toContain("By matching words");
    // The first mate reads the answered card back, and finds no guess there either.
    await waitForFirstmateIdle(page);
    await askFirstmate(page, GUESSED_CARD_READ_PROMPT);
    const read = served()
      .map(sinceLastUser)
      .filter(({ user }) => user.includes(GUESSED_CARD_READ_PROMPT))
      .flatMap(({ results }) => results)
      .join("\n");
    expect(read).toContain("Titles only");
    expect(served().join("\n")).not.toMatch(/advocate's guess|52%/i);

    // Among past cards the mark stays beside the choice made, until the switch goes off.
    await page.evaluate((id) => window.infinitary.cards.showPast(id), GUESSED_CARD_ID);
    const past = page.locator(`[data-past-card="${GUESSED_CARD_ID}"]`);
    await expect(past).toBeVisible();
    await expect(bodyIn(past).locator('input[value="titles"]')).toBeChecked();
    const pastMark = bodyIn(past).locator('label:has(input[value="both"]) [data-inf-advocate]');
    await expect(pastMark).toHaveAttribute("aria-label", "Your advocate's guess, 52%, not sure");
    await expect(onButton).toHaveCount(1);
    await turnSwitch(page, false);
    expect(savedSwitch(userDataDir)).toBeUndefined();
    await expect(bodyIn(past).locator("[data-inf-advocate-room]")).toHaveCount(0);
    await expect(onButton).toHaveCount(0);
  } finally {
    await launched.close();
  }
});
