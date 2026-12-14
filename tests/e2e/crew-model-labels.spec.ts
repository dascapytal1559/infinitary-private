import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { CREW_NAMES_UP_TO } from "../../src/renderer/src/character/crew/orbitalPlanes";
import { modelDisplayName } from "../../src/shared/modelDisplayName";
import {
  crewLabelLayout,
  crewModelName,
  crewModelNames,
  crewPlaneCounts,
  crewSummary,
  waitForFirstmateIdle,
} from "./crew";
import { crewRoster } from "./crewRoster";
import { type LaunchedApp, launchApp } from "./launch";
import { CANCEL_PROMPT_MARKER, SPAWN_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";
import { expandDock, expectRecordBody, hideRecord, pressRow, recordCard, taskFact } from "./rails";
import {
  SHORT_TITLE_CHANGE,
  SHORT_TITLE_CHANGE_ASK,
  SHORT_TITLE_START,
  SHORT_TITLE_START_ASK,
  shortTitles,
} from "./scenarios/shortTitles";
import { settingRow } from "./settings";
import { setThemeViaSettings } from "./theme";
import { focusOn, pressKey } from "./windowKeys";

const roster = (count: number) => crewRoster(count);

/** A model's name as the home page says it: the approved plan drops the maker's word there alone. */
const homeModelName = (model: Parameters<typeof modelDisplayName>[0]) =>
  modelDisplayName(model).replace(/^Claude /, "");

test("crew model names default on, toggle immediately and survive restart independently of window storage", async () => {
  const fixture = await roster(6);
  let app: LaunchedApp = await launchApp({ ...fixture, withMockProvider: true });
  const expected: [string, string] = [
    modelDisplayName(fixture.models[0]),
    modelDisplayName(fixture.models[1]),
  ];
  try {
    const { page } = app;
    await expect(crewModelNames(page)).toHaveCount(6);
    await expect(crewModelName(page, "label-crew-0")).toHaveText(homeModelName(fixture.models[0]));
    await expect(crewModelName(page, "label-crew-1")).toHaveText(homeModelName(fixture.models[1]));
    const view = await page.evaluate(() => window.infinitary.models.slots());
    const rows = [...view.models, ...view.byName];
    for (const model of fixture.models)
      expect(
        rows.find((row) => row.provider === model.provider && row.id === model.id)?.label,
      ).toBe(model.label);
    const board = await page.evaluate(() => window.infinitary.tasks.board());
    expect(board.tasks.find((task) => task.id === "label-crew-0")?.model).toBe(
      `${fixture.models[0].provider}/${fixture.models[0].id}`,
    );
    const evidence = {
      catalog: fixture.models.map((model) =>
        rows.find((row) => row.provider === model.provider && row.id === model.id),
      ),
      assignments: board.tasks.map(({ id, model }) => ({ id, model })),
      visible: await crewModelNames(page).allTextContents(),
      hiddenAfterRestart: false,
      shownAgain: false,
      hiddenBehindRecordAndRestored: false,
    };
    await page.emulateMedia({ reducedMotion: "reduce" });
    mkdirSync(test.info().outputPath("crew-model-labels"), { recursive: true });
    await page.screenshot({
      animations: "disabled",
      path: test.info().outputPath("crew-model-labels/default-dark.png"),
    });
    // Pointing at a name is pointing at its crewmate: its summary carries
    // the complete model name, and leaving it or Esc closes it.
    await crewModelName(page, "label-crew-1").hover();
    await expect(crewSummary(page)).toHaveAttribute("data-crew-summary", "label-crew-1");
    await expect(taskFact(crewSummary(page), "model")).toHaveText(expected[1]);
    await page.mouse.move(12, 12);
    await expect(crewSummary(page)).toHaveCount(0);
    await crewModelName(page, "label-crew-1").hover();
    await expect(crewSummary(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(crewSummary(page)).toHaveCount(0);
    // Current main uses records in the card stack: their hidden/inert frame
    // must also hide names and inspection, then restore the single orbit.
    const task = board.tasks.find((task) => task.id === "label-crew-0");
    if (!task) throw new Error("The seeded task record is missing");
    await focusOn(crewModelName(page, "label-crew-1"));
    await expect(crewSummary(page)).toBeVisible();
    await expandDock(page, "now");
    await pressRow(page, task.key);
    await expect(recordCard(page)).toHaveAttribute("data-task-record", task.id);
    await expectRecordBody(page);
    await expect(crewModelNames(page)).toHaveCount(0);
    await expect(crewSummary(page)).toHaveCount(0);
    await hideRecord(page).click();
    await expect(crewModelNames(page)).toHaveCount(6);
    evidence.hiddenBehindRecordAndRestored = true;
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Appearance", exact: true }).click();
    const toggle = page.locator('[data-setting="crew-model-names"]').getByRole("switch");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.settings.getPreferences())).appearance
            .showCrewModelNames,
      )
      .toBe(false);
    await page.screenshot({
      animations: "disabled",
      path: test.info().outputPath("crew-model-labels/setting-off.png"),
    });
    await page.keyboard.press("Escape");
    await expect(crewModelNames(page)).toHaveCount(0);
    await page.screenshot({
      animations: "disabled",
      path: test.info().outputPath("crew-model-labels/hidden.png"),
    });
    await setThemeViaSettings(page, "light");
    expect(
      (await page.evaluate(() => window.infinitary.settings.getPreferences())).appearance
        .showCrewModelNames,
    ).toBe(false);
    await app.close();
    for (const name of [
      "Local Storage",
      "Session Storage",
      "IndexedDB",
      "databases",
      "WebStorage",
    ]) {
      // e2e-fixture: mutation -- Prove saved crew labels survive loss of window caches or the account catalog.
      rmSync(join(fixture.userDataDir, name), { recursive: true, force: true });
    }
    app = await launchApp({ ...fixture, withMockProvider: true });
    // Hidden names must not remove the seeded crew. Formation tuning is owned
    // by the orbit tests, not by this restart/persistence journey.
    await expect
      .poll(async () => (await crewPlaneCounts(app.page)).reduce((sum, count) => sum + count, 0))
      .toBe(6);
    await expect(crewModelNames(app.page)).toHaveCount(0);
    expect(
      (await app.page.evaluate(() => window.infinitary.settings.getPreferences())).appearance
        .showCrewModelNames,
    ).toBe(false);
    evidence.hiddenAfterRestart =
      (await app.page.evaluate(() => window.infinitary.settings.getPreferences())).appearance
        .showCrewModelNames === false;
    await app.page.getByRole("button", { name: "Settings", exact: true }).click();
    await app.page.getByRole("tab", { name: "Appearance", exact: true }).click();
    const restored = app.page.locator('[data-setting="crew-model-names"]').getByRole("switch");
    await expect(restored).toHaveAttribute("aria-checked", "false");
    await restored.click();
    await expect
      .poll(
        async () =>
          (await app.page.evaluate(() => window.infinitary.settings.getPreferences())).appearance
            .showCrewModelNames,
      )
      .toBe(true);
    await app.page.keyboard.press("Escape");
    await expect(crewModelNames(app.page)).toHaveCount(6);
    evidence.shownAgain =
      (await app.page.evaluate(() => window.infinitary.settings.getPreferences())).appearance
        .showCrewModelNames === true;
    writeFileSync(
      test.info().outputPath("crew-model-labels/behavior.json"),
      `${JSON.stringify(evidence, null, 2)}\n`,
    );
    await app.page.emulateMedia({ reducedMotion: "reduce" });
    await app.page.screenshot({
      animations: "disabled",
      path: test.info().outputPath("crew-model-labels/restored-light.png"),
    });
  } finally {
    await app.close();
  }
});

// Names show only while the one orbit has eight crew or fewer (captain, INF-1179).
test("names switched off stay off while the crew grows past eight and back", async () => {
  const count = CREW_NAMES_UP_TO;
  const fixture = await roster(count);
  // Only the local mock may serve new turns. The existing isolated idle tasks
  // keep their assigned identities even when their catalog is unavailable.
  // e2e-fixture: mutation -- Prove saved crew labels survive loss of window caches or the account catalog.
  rmSync(join(fixture.userDataDir, "accounts"), { recursive: true, force: true });
  const app = await launchApp({ ...fixture, withMockProvider: true });
  const title = "Second orbit example";
  const send = async (text: string) => {
    const input = promptInput(app.page);
    await input.fill(text);
    await input.press("Enter");
  };
  const onStage = async () =>
    (await crewPlaneCounts(app.page)).reduce((sum, value) => sum + value, 0);
  const switchNames = async () => {
    await app.page.getByRole("button", { name: "Settings", exact: true }).click();
    await app.page.getByRole("tab", { name: "Appearance", exact: true }).click();
    await app.page.locator('[data-setting="crew-model-names"]').getByRole("switch").click();
    await app.page.keyboard.press("Escape");
  };
  const showNames = async () =>
    (await app.page.evaluate(() => window.infinitary.settings.getPreferences())).appearance
      .showCrewModelNames;
  try {
    const { page } = app;
    await expect(crewModelNames(page)).toHaveCount(count);
    await switchNames();
    await expect.poll(showNames).toBe(false);
    await expect(crewModelNames(page)).toHaveCount(0);
    // One more crewmate than names show for, then back.
    await send(`${SPAWN_PROMPT_MARKER} ${title}`);
    await expect.poll(onStage, { timeout: 30_000 }).toBe(count + 1);
    await send(`${CANCEL_PROMPT_MARKER}${title}`);
    // The closing note hides the stage (INF-547), so its painted crew
    // count may still be nine. Dismiss the note before reading the stage.
    const notes = () => app.page.evaluate(() => window.infinitary.cards.list());
    await expect
      .poll(async () => (await notes()).map((card) => card.author))
      .toEqual(["firstmate"]);
    const [note] = await notes();
    await app.page.evaluate((id) => window.infinitary.cards.noteDone(id), note?.id ?? "");
    await expect.poll(notes).toEqual([]);
    await expect.poll(onStage, { timeout: 30_000 }).toBe(count);
    // The captain's off survived both changes.
    await expect(crewModelNames(page)).toHaveCount(0);
    expect(await showNames()).toBe(false);
    await switchNames();
    await expect(crewModelNames(page)).toHaveCount(count);
  } finally {
    await app.close();
  }
});

/**
 * The captain's ask, and the plan they approved for it: a two or three word
 * title of the work over each crewmate's model, with a switch in Settings,
 * Appearance for each line, on until switched off.
 */
test("a crewmate's short work title stands over its model, and each line has a switch that is kept", async () => {
  const titles = ["Setup guide", "Calendar invite parsing"];
  // The third was filed before short titles, so it has none.
  const fixture = await crewRoster(3, { shortTitle: (index) => titles[index] });
  const model = homeModelName(fixture.models[0]);
  let app: LaunchedApp = await launchApp({ ...fixture, withMockProvider: true });
  const drawn = async (index: number) =>
    (await crewLabelLayout(app.page, `label-crew-${index}`)).lines.map((line) => line.words);
  const appearance = async () => {
    await app.page.getByRole("button", { name: "Settings", exact: true }).click();
    await app.page.getByRole("tab", { name: "Appearance", exact: true }).click();
  };
  const titleSwitch = () => settingRow(app.page, "crew-work-titles").getByRole("switch");
  const modelSwitch = () => settingRow(app.page, "crew-model-names").getByRole("switch");
  try {
    await test.step("the title is the upper line, whole, and both stand over the crewmate", async () => {
      await expect(crewModelNames(app.page)).toHaveCount(3);
      const { lines, glyph, stage } = await crewLabelLayout(app.page, "label-crew-0");
      const [title, modelLine] = lines;
      if (!title || !modelLine) throw new Error("The label lacks a line");
      expect([title.words, modelLine.words]).toEqual(["Setup guide", model]);
      expect(title.cut).toBe(false);
      expect(title.bottom).toBeLessThanOrEqual(modelLine.top + 0.5);
      expect(modelLine.bottom).toBeLessThan(glyph.top);
      expect(title.top).toBeGreaterThanOrEqual(stage.top);
      expect((await crewLabelLayout(app.page, "label-crew-1")).lines[0]).toMatchObject({
        words: "Calendar invite parsing",
        cut: false,
      });
      expect(await drawn(2)).toEqual([model]);
      await expect(crewModelName(app.page, "label-crew-0")).toHaveAccessibleName(
        `Setup guide, ${model}`,
      );
    });

    await test.step("the label opens the summary with the whole title and the full model name", async () => {
      await focusOn(crewModelName(app.page, "label-crew-0"));
      await expect(taskFact(crewSummary(app.page), "task")).toContainText("Label example 1");
      await expect(taskFact(crewSummary(app.page), "model")).toHaveText(
        modelDisplayName(fixture.models[0]),
      );
      await app.page.keyboard.press("Escape");
      await expect(crewSummary(app.page)).toHaveCount(0);
    });

    await test.step("Space switches titles off and leaves the models", async () => {
      await appearance();
      await expect(titleSwitch()).toHaveAttribute("aria-checked", "true");
      await pressKey(titleSwitch(), "Space");
      await expect(titleSwitch()).toHaveAttribute("aria-checked", "false");
      await expect(modelSwitch()).toHaveAttribute("aria-checked", "true");
      await app.page.keyboard.press("Escape");
      await expect.poll(() => drawn(0)).toEqual([model]);
    });

    await test.step("the choice is kept through a restart, and with both off no label shows", async () => {
      await app.close();
      app = await launchApp({ ...fixture, withMockProvider: true });
      await expect(crewModelNames(app.page)).toHaveCount(3);
      expect(await drawn(0)).toEqual([model]);
      await appearance();
      await expect(titleSwitch()).toHaveAttribute("aria-checked", "false");
      await pressKey(modelSwitch(), "Space");
      await expect(modelSwitch()).toHaveAttribute("aria-checked", "false");
      await app.page.keyboard.press("Escape");
      await expect
        .poll(async () => (await crewPlaneCounts(app.page)).reduce((sum, count) => sum + count, 0))
        .toBe(3);
      await expect(crewModelNames(app.page)).toHaveCount(0);
    });

    await test.step("titles alone draw only the crewmates that have one", async () => {
      await appearance();
      await pressKey(titleSwitch(), "Space");
      await expect(titleSwitch()).toHaveAttribute("aria-checked", "true");
      await app.page.keyboard.press("Escape");
      await expect(crewModelNames(app.page)).toHaveCount(2);
      expect(await drawn(0)).toEqual(["Setup guide"]);
    });
  } finally {
    await app.close();
  }
});

// The approved plan: the first mate writes the short title, and a new one with a new title.
test("the first mate's short title shows over the crewmate it starts, and changes with the work", async () => {
  const app = await launchApp({ withMockProvider: true, scenarios: [shortTitles] });
  const { page } = app;
  const ask = async (words: string) => {
    const input = promptInput(page);
    await expect(input).toBeEnabled();
    await input.fill(words);
    await input.press("Enter");
  };
  const started = async (title: string) =>
    (await page.evaluate(() => window.infinitary.tasks.board())).tasks.find(
      (task) => task.title === title,
    )?.id;
  const titleOver = async (id: string) => (await crewLabelLayout(page, id)).lines[0]?.words;
  try {
    await ask(SHORT_TITLE_START_ASK);
    await expect.poll(() => started(SHORT_TITLE_START.title), { timeout: 30_000 }).toBeTruthy();
    const id = await started(SHORT_TITLE_START.title);
    if (!id) throw new Error("The started task is missing");
    await expect(crewModelName(page, id)).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => titleOver(id)).toBe(SHORT_TITLE_START.shortTitle);
    await waitForFirstmateIdle(page);
    await ask(SHORT_TITLE_CHANGE_ASK);
    await expect.poll(() => titleOver(id), { timeout: 30_000 }).toBe(SHORT_TITLE_CHANGE.shortTitle);
    expect(await started(SHORT_TITLE_CHANGE.title)).toBe(id);
  } finally {
    await app.close();
  }
});
