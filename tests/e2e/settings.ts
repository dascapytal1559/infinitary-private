import { type ElectronApplication, expect, type Locator, type Page } from "@playwright/test";
import { overflows, settled, within } from "./layout";

/** The shared Settings shell must fit, including both of its side gutters. */
export async function assertSettingsFits(page: Page) {
  const screen = page.locator('[data-screen-label="Settings"]');
  const column = page.locator("[data-settings-column]");
  const layout = await settled(page, () =>
    column.evaluate((el) => {
      const screen = el.closest<HTMLElement>('[data-screen-label="Settings"]');
      const tabs = el.querySelector('[role="tablist"]');
      if (!screen || !tabs) throw new Error("Settings layout missing");
      const columnBox = el.getBoundingClientRect();
      const screenBox = screen.getBoundingClientRect();
      const tabsBox = tabs.getBoundingClientRect();
      const style = getComputedStyle(el);
      // Settings intentionally scrolls vertically; compare horizontal bounds only.
      const strip = (x: number, width: number) => ({ x, y: 0, width, height: 1 });
      return {
        viewport: strip(screenBox.x, screen.clientWidth),
        column: strip(columnBox.x, columnBox.width),
        tabs: strip(tabsBox.x, tabsBox.width),
        paddingLeft: Number.parseFloat(style.paddingLeft),
        paddingRight: Number.parseFloat(style.paddingRight),
        verticalOverflow: screen.scrollHeight - screen.clientHeight,
        scrollbarWidth: screenBox.width - screen.clientWidth,
      };
    }),
  );
  expect(within(layout.column, layout.viewport), "column stays inside the scroll region").toEqual(
    [],
  );
  expect(await overflows(screen), "Settings has no horizontal scrolling").toBe(0);
  expect(await overflows(column), "section content fits the column").toBe(0);
  expect(layout.paddingLeft).toBeGreaterThan(0);
  expect(layout.paddingRight).toBeGreaterThan(0);
  const paddedContent = {
    ...layout.column,
    x: layout.column.x + layout.paddingLeft,
    width: layout.column.width - layout.paddingLeft - layout.paddingRight,
  };
  expect(within(layout.tabs, paddedContent), "tabs stay inside both side gutters").toEqual([]);
  expect(layout.tabs.x - layout.viewport.x).toBeGreaterThanOrEqual(layout.paddingLeft);
  expect(
    layout.viewport.x + layout.viewport.width - (layout.tabs.x + layout.tabs.width),
  ).toBeGreaterThanOrEqual(layout.paddingRight);
  return layout;
}

/**
 * The Settings card's Hide (its minus): Settings is a card on the stage
 * (docs/renderer.md, "Settings on the stage"), left as any card is.
 */
export function settingsHide(page: Page): Locator {
  return page
    .getByRole("region", { name: "Settings", exact: true })
    .getByRole("button", { name: "Hide", exact: true });
}

/** Hides the Settings card with its Hide and waits until it has left the stage. */
export async function hideSettings(page: Page): Promise<void> {
  await settingsHide(page).click();
  await settingsGone(page);
}

/**
 * Waits until Settings has left, whichever way it was left. It asks for
 * Settings' own label: while the card leaves the stage, the home screen's
 * label is back beside it, so "the screen's label" names two elements.
 */
export async function settingsGone(page: Page): Promise<void> {
  await expect(page.locator('[data-screen-label="Settings"]')).toHaveCount(0);
}

/**
 * The shown Settings tab's page, by its tab's id in the built-in manifest
 * (`data-settings-section`), never by its label: Intelligence is
 * `subscriptions`.
 */
export function settingsSection(page: Page, id: string) {
  return page.locator(`[role="tabpanel"][data-settings-section="${id}"]`);
}

/** Settings feedback has stable hooks independent of its generated words. */
export function settingRow(page: Page, id: string) {
  return page.locator(`[data-setting="${id}"]`);
}

/**
 * Opens an entry on a Settings list page (docs/renderer.md, "List pages") by
 * pressing its row in the list, as a person does; an entry already open stays.
 */
export async function openListEntry(page: Page, section: string, id: string): Promise<void> {
  const row = settingsSection(page, section).locator(`[data-list-group] [data-list-row="${id}"]`);
  if ((await row.getAttribute("aria-current")) === "true") return;
  await row.click();
  await expect(row).toHaveAttribute("aria-current", "true");
}

/** A runbook's open entry on Settings → Runbooks, which holds its switch, View and what it adds. */
export async function runbookEntry(page: Page, id: string): Promise<Locator> {
  await openListEntry(page, "runbooks", id);
  return settingRow(page, `runbook-${id}`);
}

export function settingsFeedback(
  page: Page,
  surface:
    | "subscriptions"
    | "sign-in"
    | "purge"
    | "model-pins"
    | "model-slots"
    | "decisions"
    | "usage-unit",
) {
  return surface === "purge"
    ? settingRow(page, "purge-task-data")
    : page.locator(`[data-settings-error="${surface}"]`);
}

/** The boundary promise: a useful reason survives, transport diagnostics do not. */
export async function assertReadableSettingsFeedback(feedback: Locator, reason: string) {
  await expect(feedback).toBeVisible();
  await expect(feedback).toContainText(reason);
  await expect(feedback).not.toContainText(
    // e2e-typed-words: Electron's transport wrapper, stated apart from the sanitizer it checks.
    /Error invoking remote method|\bfm:|(?:Type|Zod)?Error:|\[object Object\]/,
  );
}

/** Login items are shared OS state, not disposable app data: box that one interface. */
export async function boxLoginItems(app: ElectronApplication) {
  await app.evaluate(({ app }) => {
    let openAtLogin = false;
    const settings = app.getLoginItemSettings();
    app.getLoginItemSettings = () => ({ ...settings, openAtLogin });
    app.setLoginItemSettings = (next) => {
      openAtLogin = next.openAtLogin ?? false;
    };
  });
}

export const REFUSAL = "The saved settings are locked. Try again.";

/**
 * Refuse ONE real request, optionally after its real writer has committed,
 * or held until `releaseSave`. The handler after it is the real one again.
 */
export async function refuseNext(
  app: ElectronApplication,
  channel: string,
  partial = false,
  reason = REFUSAL,
  hold = false,
) {
  await app.evaluate(
    ({ ipcMain }, { channel, partial, reason, hold }) => {
      const handlers = (
        ipcMain as typeof ipcMain & {
          _invokeHandlers: Map<string, Parameters<typeof ipcMain.handle>[1]>;
        }
      )._invokeHandlers;
      const original = handlers.get(channel);
      if (!original) throw new Error(`Missing handler: ${channel}`);
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, async (event, ...args) => {
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, original);
        const perform = async () => {
          if (partial) await original(event, ...args);
          throw new TypeError(reason);
        };
        if (!hold) return perform();
        return new Promise((_resolve, reject) => {
          (
            globalThis as typeof globalThis & { releaseSettingsSave?: () => void }
          ).releaseSettingsSave = () => {
            delete (globalThis as typeof globalThis & { releaseSettingsSave?: () => void })
              .releaseSettingsSave;
            void perform().catch(reject);
          };
        });
      });
    },
    { channel, partial, reason, hold },
  );
}

/** Lets the refusal `refuseNext` held answer. */
export async function releaseSave(app: ElectronApplication) {
  await expect
    .poll(() =>
      app.evaluate(() =>
        Boolean(
          (globalThis as typeof globalThis & { releaseSettingsSave?: () => void })
            .releaseSettingsSave,
        ),
      ),
    )
    .toBe(true);
  await app.evaluate(() =>
    (
      globalThis as typeof globalThis & { releaseSettingsSave?: () => void }
    ).releaseSettingsSave?.(),
  );
}
