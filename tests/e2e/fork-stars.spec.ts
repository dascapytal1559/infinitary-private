import { expect, type Page, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { launchApp } from "./launch";
import { settingsSection } from "./settings";
import { focusOn, pressKey, pressWindowKey } from "./windowKeys";

// The captain: "Can you give each Items in fork features a star icon When I
// hover over each card, it should allow me to click a star next to the title or
// unclick it if it's already starred but the star outline shouldn't show unless
// I hover over it." Every feature works from the keyboard (AGENTS.md).

const rows = (page: Page) => page.locator("[data-fork-features] [data-setting-row]");
const star = (page: Page, at: number) => rows(page).nth(at).getByRole("button");

async function openFeatures(page: Page, app: Parameters<typeof pressWindowKey>[0]) {
  await pressWindowKey(app, ",", ["meta"]);
  await page.getByRole("tab", { name: m.panelSettingsFork() }).click();
  await expect(rows(page).first()).toBeVisible();
}

test("a Features star shows under the pointer or the keyboard, stays once set, and survives a restart", async () => {
  const app = await launchApp({ withMockProvider: true });
  let second: Awaited<ReturnType<typeof launchApp>> | undefined;
  const { page } = app;
  try {
    await openFeatures(page, app.app);
    const names = await rows(page).evaluateAll((all) =>
      all.map((row) => row.getAttribute("aria-label") ?? ""),
    );
    const last = names.length - 1;

    await test.step("at rest no star shows; under the pointer one does, and a click keeps it", async () => {
      await page.mouse.move(0, 0);
      await expect(star(page, 1)).toHaveCSS("opacity", "0");
      await rows(page).nth(1).hover();
      await expect(star(page, 1)).toHaveCSS("opacity", "1");
      await expect(star(page, 1)).toHaveAccessibleName(
        m.settingsForkStar({ name: names[1] ?? "" }),
      );
      await star(page, 1).click();
      await page.mouse.move(0, 0);
      await expect(star(page, 1)).toHaveAttribute("aria-pressed", "true");
      await expect(star(page, 1)).toHaveCSS("opacity", "1");
      await star(page, 1).click();
      await page.mouse.move(0, 0);
      await expect(star(page, 1)).toHaveAttribute("aria-pressed", "false");
    });

    await test.step("the list is one Tab stop, and arrows, Home, End, Space and Enter work it", async () => {
      await expect(page.locator('[data-fork-features] [tabindex="0"]')).toHaveCount(1);
      await focusOn(rows(page).nth(1));
      await pressKey(rows(page).nth(1), "ArrowUp");
      await expect(rows(page).nth(0)).toBeFocused();
      await expect(star(page, 0)).toHaveCSS("opacity", "1");
      await pressKey(rows(page).nth(0), "ArrowDown");
      await pressKey(rows(page).nth(1), "ArrowDown");
      await expect(rows(page).nth(2)).toBeFocused();
      await pressKey(rows(page).nth(2), "Space");
      await expect(star(page, 2)).toHaveAttribute("aria-pressed", "true");
      await expect(star(page, 2)).toHaveAccessibleName(
        m.settingsForkUnstar({ name: names[2] ?? "" }),
      );
      await pressKey(rows(page).nth(2), "End");
      await expect(rows(page).nth(last)).toBeFocused();
      await pressKey(rows(page).nth(last), "Enter");
      await expect(star(page, last)).toHaveAttribute("aria-pressed", "true");
      await pressKey(rows(page).nth(last), "Home");
      await expect(rows(page).nth(0)).toBeFocused();
      await pressKey(rows(page).nth(0), "Tab");
      await expect(page.locator("[data-fork-features] :focus")).toHaveCount(0);
    });

    await test.step("a restart keeps the stars", async () => {
      await app.close();
      second = await launchApp({
        withMockProvider: true,
        userDataDir: app.userDataDir,
        homeDir: app.homeDir,
      });
      await openFeatures(second.page, second.app);
      for (const at of [2, last]) {
        await expect(star(second.page, at)).toHaveAttribute("aria-pressed", "true");
      }
      await expect(second.page.locator('[data-fork-star][aria-pressed="true"]')).toHaveCount(2);
    });
  } finally {
    await (second ?? app).close();
  }
});
