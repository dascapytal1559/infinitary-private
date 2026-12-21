import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import seedCrew from "../helpers/browserHomes/crew-organizations";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { focusOn, pressKey, pressWindowKey, typeInto } from "./windowKeys";

/**
 * INF-486, the captain: "we can manually create a collection of projects",
 * and its plan's "a hand-made group ... rings on Home and a rule kept for it
 * reaches those three and no fourth" and "Settings lists the rules a project
 * starts or stops reading before Save", by keys alone as every feature works.
 * The data is four projects with crew in a private home, one project of them
 * left out of the group. Who reads a rule is
 * `src/core/workspace/projectGroups.test.ts`'s; this holds the way there:
 * the group made in Settings, and the icon chosen for it there ("Can we get
 * project groups an icon as well?"), reach Home's ring and the Knowledge editor,
 * and a change to it says what it does before it is saved.
 */

const MEMBERS = ["aussie-radar", "baby-project", "home-server"];
const OUTSIDE = "wallet";
const GROUP = "Home lab";
const SPARE = "Spare";
const RULE = "Deploy on green";
/** The app's own icon, standing in for a picture someone chose. */
const PICTURE = "packaging/build/linux-icons/256x256.png";

const focused = (page: Page) => page.locator(":focus");

/** Adds one project from the select that has focus: its first letter, Tab to Add, Enter. */
async function addByKeys(page: Page, project: string) {
  const choice = page.locator("[data-group-add-choice]");
  await expect(choice).toBeFocused();
  await page.keyboard.press(project.charAt(0));
  await expect(choice.locator("option:checked")).toHaveText(project);
  await page.keyboard.press("Tab");
  expect(await focused(page).evaluate((element) => element.matches(":focus-visible"))).toBe(true);
  await page.keyboard.press("Enter");
}

test("a group made by hand in Settings rings on Home, and a change to it lists its rules before Save", async () => {
  const userDataDir = scratchDir("infinitary-project-groups-e2e-");
  for (const name of [...MEMBERS, OUTSIDE]) mkdirSync(join(userDataDir, name), { recursive: true });
  seedCrew(userDataDir, {
    projects: [...MEMBERS, OUTSIDE].map((name, index) => ({ name, key: `P${index + 1}`, crew: 1 })),
  });
  const launched = await launchApp({ withMockProvider: true, userDataDir });
  try {
    const { app, page } = launched;
    const ring = page.locator("[data-organization]");
    const shifts = page.locator("[data-rule-shift]");
    const line = page.locator("[data-group-line]");
    const openProjects = async () => {
      await pressWindowKey(app, ",", ["meta"]);
      await pressKey(page.locator('[role="tab"][id$="-tab-projects"]'), "Enter");
    };
    await expect(page.locator("[data-project-sun]")).toHaveCount(4);
    await expect(ring).toHaveCount(0);

    await test.step("Add group, a name and three projects, then Save", async () => {
      await openProjects();
      await pressKey(page.locator("[data-group-add]"), "Enter");
      await expect(page.locator('[data-group-page="new"]')).toBeVisible();
      await expect(page.locator("[data-project-back]")).toBeFocused();
      await page.keyboard.press("Tab");
      await typeInto(page.getByLabel(m.settingsProjectsGroupNameLabel()), GROUP);
      await page.keyboard.press("Tab");
      for (const project of MEMBERS) await addByKeys(page, project);
      await expect(page.locator("[data-group-member]")).toHaveCount(3);
      await pressKey(page.getByRole("button", { name: m.settingsProjectsFolderSave() }), "Enter");
      // Its letters stand in for the icon it does not have yet.
      await expect(line).toHaveText(`HL${GROUP}${m.settingsProjectsCount({ count: 3 })}`);
      await expect(line).toBeFocused();
    });

    await test.step("Home rings the three under the group's name", async () => {
      await page.keyboard.press("Escape");
      await expect(ring).toHaveAccessibleName(GROUP);
    });

    await test.step("a picture chosen on the group's page saves at once and stands in the ring", async () => {
      await openProjects();
      await pressKey(line, "Enter");
      const icon = page.locator("[data-project-icon-row]");
      await focusOn(icon.getByRole("button", { name: m.settingsProjectsIconChange() }));
      await icon.locator("input[type=file]").setInputFiles(PICTURE);
      await expect(icon.locator("img")).toBeVisible();
      await pressKey(page.locator("[data-project-back]"), "Enter");
      await expect(line.locator("img")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(ring.locator("img")).toBeVisible();
    });

    let rule = "";
    await test.step("a rule kept for the group is listed before a fourth project joins it", async () => {
      const [group] = (await page.evaluate(() => window.infinitary.projects.groups())).groups;
      if (!group?.scope) throw new Error("The group takes no rules.");
      const kept = await page.evaluate(
        ([scope, title]) =>
          window.infinitary.knowledge.setDirection({
            op: "add",
            scope,
            title,
            text: "Deploy a green build without asking.",
            reason: "Written in Settings",
          }),
        [group.scope, RULE] as const,
      );
      rule = kept.direction.id;
      await openProjects();
      await pressKey(line, "Enter");
      await expect(shifts).toHaveCount(0);
      await focusOn(page.locator("[data-group-add-choice]"));
      await addByKeys(page, OUTSIDE);
      await expect(shifts).toHaveText(m.projectsGroupShiftStarts({ project: OUTSIDE, count: 1 }));
      await expect(
        page.locator("[data-rule-shifts]").getByText(RULE, { exact: true }),
      ).toBeVisible();
      await pressKey(page.getByRole("button", { name: m.settingsProjectsFolderCancel() }), "Enter");
      await expect(line).toContainText(m.settingsProjectsCount({ count: 3 }));
    });

    await test.step("a rule reworded since it was listed saves nothing until Save is pressed again", async () => {
      await pressKey(line, "Enter");
      await focusOn(page.locator("[data-group-add-choice]"));
      await addByKeys(page, OUTSIDE);
      await expect(shifts).toHaveCount(1);
      await page.evaluate(
        (id) =>
          window.infinitary.knowledge.setDirection({
            op: "revise",
            id,
            text: "Deploy a green build without asking, production too.",
            reason: "Written in Settings",
          }),
        rule,
      );
      await pressKey(page.getByRole("button", { name: m.settingsProjectsFolderSave() }), "Enter");
      await expect(page.locator('[data-settings-error="project-group"]')).toHaveText(
        m.settingsProjectsGroupStale(),
      );
      await expect(shifts).toHaveCount(1);
      const saved = await page.evaluate(() => window.infinitary.projects.groups());
      expect(saved.groups[0]?.projects).toHaveLength(3);
    });

    await test.step("Save adds it, and the group cannot be deleted while it holds the rule", async () => {
      await pressKey(page.getByRole("button", { name: m.settingsProjectsFolderSave() }), "Enter");
      await expect(line).toContainText(m.settingsProjectsCount({ count: 4 }));
      await pressKey(line, "Enter");
      await expect(page.locator("[data-group-delete]")).toBeDisabled();
    });

    await test.step("Escape leaves a draft unsaved, and a group that holds no rule is deleted", async () => {
      await page.keyboard.press("Escape");
      await expect(line).toBeFocused();
      await pressKey(page.locator("[data-group-add]"), "Enter");
      const name = page.getByLabel(m.settingsProjectsGroupNameLabel());
      await focusOn(name);
      await typeInto(name, "Never saved");
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-group-add]")).toBeFocused();
      await expect(line).toHaveCount(1);

      await page.keyboard.press("Enter");
      await focusOn(name);
      await typeInto(name, SPARE);
      await page.keyboard.press("Enter");
      const spare = line.filter({ hasText: SPARE });
      await expect(spare).toBeFocused();
      await page.keyboard.press("Enter");
      await pressKey(page.locator("[data-group-delete]"), "Enter");
      const cancel = page.getByRole("button", {
        name: m.settingsProjectsRemoveCancel(),
        exact: true,
      });
      await expect(cancel.last()).toBeFocused();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect(page.locator("[data-group-add]")).toBeFocused();
      await expect(line).toHaveCount(1);
      await expect(line).toContainText(GROUP);
    });
  } finally {
    await launched.close();
  }
});
