import type { Page } from "@playwright/test";
import type { Appearance } from "../../src/shared/preferences";

/** Saves Settings → Panels, "Tasks" choices as the window's own controls do. */
export async function chooseTasksRows(
  page: Page,
  choice: Pick<Appearance, "dependencyArrows" | "queuedRows">,
): Promise<void> {
  await page.evaluate(async (chosen) => {
    const { appearance } = await window.infinitary.settings.getPreferences();
    await window.infinitary.settings.setAppearance({ ...appearance, ...chosen });
  }, choice);
}
