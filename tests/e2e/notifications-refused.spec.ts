import { expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { type LaunchedApp, launchApp } from "./launch";
import { settingRow, settingsSection } from "./settings";
import { MAC_ONLY_TAG } from "./tags";
import { focusOn, pressWindowKey } from "./windowKeys";

/**
 * A Mac that refuses the app's notifications says so beside the notification
 * choice in Settings → General (docs/view.md, "Notifications"). Intent:
 * INF-338, from what INF-337 found: macOS refused every notification while
 * Settings showed them as on. INFINITARY_NOTIFICATIONS_REFUSED stands in for
 * macOS's answer.
 */

test.skip(process.platform !== "darwin", "the Allow notifications switch is macOS's");

function setMacRefuses(launched: LaunchedApp, refuses: boolean): Promise<void> {
  return launched.app.evaluate(
    (_electron, value) => {
      process.env.INFINITARY_NOTIFICATIONS_REFUSED = value;
    },
    refuses ? "1" : "0",
  );
}

/** The window coming back to the front, as from System Settings. */
const returnToWindow = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("focus")));

test("a Mac that refuses notifications is named beside the choice, which leads to System Settings by keyboard", {
  tag: MAC_ONLY_TAG,
}, async () => {
  const launched = await launchApp({ env: { INFINITARY_NOTIFICATIONS_REFUSED: "1" } });
  try {
    const { app, page } = launched;
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      (globalThis as { __opened?: string[] }).__opened = opened;
      shell.openExternal = async (url: string) => {
        opened.push(url);
      };
    });
    await pressWindowKey(app, ",", ["meta"]);
    await expect(settingsSection(page, "general")).toBeVisible();
    const row = settingRow(page, "notifications");
    const refused = row.getByText(
      "macOS is blocking Infinitary's notifications on this computer. Turn on Allow notifications in System Settings, under Notifications, Infinitary.",
    );
    const openSettings = row.getByRole("button", { name: "Open System Settings" });
    const choice = (name: string) => row.getByRole("radio", { name, exact: true });
    await expect(refused).toBeVisible();

    // From the choice, Tab reaches the button.
    await focusOn(choice(m.settingsGeneralNotifyPriority()));
    await page.keyboard.press("Tab");
    await expect(openSettings).toBeFocused();
    await page.keyboard.press("Enter");
    await expect
      .poll(() => app.evaluate(() => (globalThis as { __opened?: string[] }).__opened))
      .toEqual([
        "x-apple.systempreferences:com.apple.preference.notifications?id=com.getinfinitary.infinitary.dev",
      ]);

    // A click, not a check: the choice moves once Settings has saved it.
    await test.step("with notifications off here, macOS's refusal changes nothing", async () => {
      await choice(m.settingsGeneralNotifyOff()).click();
      await expect(refused).toHaveCount(0);
      await choice(m.settingsGeneralNotifyEvery()).click();
      await expect(refused).toBeVisible();
    });

    await test.step("turned on in System Settings, the line goes as the window comes back", async () => {
      await setMacRefuses(launched, false);
      await returnToWindow(page);
      await expect(refused).toHaveCount(0);
      await expect(openSettings).toHaveCount(0);
      await expect(choice(m.settingsGeneralNotifyEvery())).toBeChecked();
    });

    await test.step("turned off there again, it is back", async () => {
      await setMacRefuses(launched, true);
      await returnToWindow(page);
      await expect(refused).toBeVisible();
    });
  } finally {
    await launched.close();
  }
});
