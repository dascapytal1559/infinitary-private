import { expect, type Page, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { launchApp } from "./launch";
import { focusOn, pressKey, pressWindowKey } from "./windowKeys";

// The captain: "Can you give each Items in fork features a star icon", and the
// plan they approved for the list page: the star is set on the open feature and
// stands at the end of its row. Every feature works from the keyboard (AGENTS.md).

const rows = (page: Page) => page.locator("[data-list-group] [data-list-row]");
const star = (page: Page) => page.locator("[data-fork-star]");

async function openFeatures(page: Page, app: Parameters<typeof pressWindowKey>[0]) {
  await pressWindowKey(app, ",", ["meta"]);
  await page.getByRole("tab", { name: m.panelSettingsFork() }).click();
  await expect(rows(page).first()).toBeVisible();
}

test("a star set on an open feature marks its row, lists it in the overview, and survives a restart", async () => {
  const app = await launchApp({ withMockProvider: true });
  let second: Awaited<ReturnType<typeof launchApp>> | undefined;
  const { page } = app;
  try {
    await openFeatures(page, app.app);
    const name = await rows(page).nth(1).locator("[data-list-name]").innerText();

    await test.step("a click sets it and another takes it off", async () => {
      await rows(page).nth(1).click();
      await expect(star(page)).toHaveAccessibleName(m.settingsForkStar({ name }));
      await star(page).click();
      await expect(star(page)).toHaveAttribute("aria-pressed", "true");
      await expect(rows(page).nth(1)).toHaveAccessibleDescription(m.settingsForkStarred());
      await expect(rows(page).nth(1).locator("[data-list-end]")).toBeVisible();
      await star(page).click();
      await expect(rows(page).nth(1).locator("[data-list-end]")).toHaveCount(0);
    });

    await test.step("the keyboard sets it, and the overview lists it", async () => {
      await focusOn(star(page));
      await pressKey(star(page), "Enter");
      await expect(star(page)).toHaveAccessibleName(m.settingsForkUnstar({ name }));
      await pressKey(star(page), "Escape");
      await expect(rows(page).nth(1)).toBeFocused();
      await expect(page.getByRole("list", { name: m.settingsForkStarred() })).toHaveText(name);
    });

    // INF-589's design pass, row 42: "A star set on one Mac shows on the other
    // Mac and the phone." Another window or a phone stars a feature through
    // the request it sends the first mate, and this open page shows it.
    await test.step("a star set from another window or a phone shows here", async () => {
      const other = await rows(page).nth(2).locator("[data-list-name]").innerText();
      await page.evaluate(
        (feature) => window.infinitary.settings.setForkStar(feature, true),
        other,
      );
      await expect(
        page.getByRole("list", { name: m.settingsForkStarred() }).getByText(other, { exact: true }),
      ).toBeVisible();
      await expect(rows(page).nth(2).locator("[data-list-end]")).toBeVisible();
      await page.evaluate(
        (feature) => window.infinitary.settings.setForkStar(feature, false),
        other,
      );
      await expect(rows(page).nth(2).locator("[data-list-end]")).toHaveCount(0);
    });

    await test.step("a restart keeps it", async () => {
      await app.close();
      second = await launchApp({
        withMockProvider: true,
        userDataDir: app.userDataDir,
        homeDir: app.homeDir,
      });
      await openFeatures(second.page, second.app);
      await expect(second.page.locator("[data-list-group] [data-list-end]")).toHaveCount(1);
      await expect(second.page.getByRole("list", { name: m.settingsForkStarred() })).toHaveText(
        name,
      );
    });
  } finally {
    await (second ?? app).close();
  }
});
