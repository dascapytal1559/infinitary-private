import type { Card } from "@shared/cards";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MAXIMIZE_LABEL, RESTORE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { drawnOut, hideSettings, settingsRegion } from "./settingsCard";
import { SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Settings as one card on the stage, above the message box. The captain's
 * ask: "The thing that's really important is to be able to look over the
 * settings and still have the input box", answered "Put all of Settings on
 * one card on the stage" (works like any card with pager and minus). The
 * gear puts it up at the front, the message box stays usable under it at
 * the laptop window and the smallest one, the tab column scrolls inside it,
 * cards that arrive wait behind it, the pager reaches it, the minus and Esc
 * hide it, it comes back on its section and scroll, a later ask moves it in
 * place, and maximized it keeps the message box. The captain's later ask,
 * "make settings always open in maximized open as a maximized card": every
 * way in opens it maximized, whatever size it was left at.
 */

const TITLES: [string, string] = ["Compare the two launch plans", "Pick the release window"];
const SIZES = [
  { width: 1280, height: 800 },
  { width: 960, height: 640 },
] as const;

const settingsCard = () =>
  document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-settings-card]`);
const screen = () =>
  document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-screen-label="Settings"]`);
const nav = () => document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-settings-nav]`);
const pagerCount = () =>
  Number(document.querySelector("[data-card-pager]")?.getAttribute("data-pager-count") ?? "1");
const selectedTab = () =>
  document.querySelector(`${SHOWN_ENTRY} [role="tab"][aria-selected="true"]`)?.textContent;
const boxShown = () =>
  messageBox()?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ?? false;
const box = (element: Element | null | undefined) => {
  if (!element) throw new Error("nothing drawn to measure");
  return element.getBoundingClientRect();
};
const shownBox = () => box(document.querySelector(SHOWN_ENTRY));

const gear = () => page.getByRole("button", { name: "Settings", exact: true });

/** The lost-focus fallback looks on the next frame, so it has looked by the second. */
const lostFocusLooked = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

async function openSettingsByGear(): Promise<void> {
  await userEvent.click(gear());
  await expect.poll(settingsCard).not.toBeNull();
  await stageAtRest();
}

/** Settings stands clear above the message box, which shows and takes words. */
function clearOfMessageBox(label: string): void {
  expect(boxShown(), `${label}: the message box shows`).toBe(true);
  expect(messageBox()?.disabled, `${label}: the message box takes words`).toBe(false);
  const settings = shownBox();
  const prompt = box(document.querySelector("[data-prompt-dock]"));
  expect(settings.bottom, `${label}: the card ends above the message box`).toBeLessThanOrEqual(
    prompt.top,
  );
}

test("Settings is one card on the stage above the message box", async () => {
  const home = subscribed(await seededHome({ titles: TITLES }));
  const listed = home["inf:cards:list"];
  if (!Array.isArray(listed) || listed.length !== 2)
    throw new Error("The seeded home read no cards");
  // The first card is up when the window opens; the second arrives later.
  const [first, second] = listed as [Card, Card];
  const bridge = fakeBridge({ ...home, "inf:cards:list": [first] });
  bridge.answer("inf:cards:seen-update", { ok: true });
  await page.viewport(SIZES[0].width, SIZES[0].height);
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLES[0], exact: true })).toBeVisible();
  await stageAtRest();

  // Section: the gear puts Settings up at the front, in front of the card, with the message box under it.
  await openSettingsByGear();
  expect(pagerCount(), "Settings is one more entry of the stack").toBe(2);
  for (const size of SIZES) {
    await page.viewport(size.width, size.height);
    await stageAtRest();
    clearOfMessageBox(`${size.width} x ${size.height}`);
    // The tab column stays inside the card, scrolling on its own when it is taller.
    const column = nav();
    const body = box(screen());
    expect(
      box(column).bottom,
      `${size.width} x ${size.height}: the tabs end inside the card`,
    ).toBeLessThanOrEqual(body.bottom);
    const last = column?.querySelector('[role="tab"]:last-of-type');
    last?.scrollIntoView({ block: "nearest" });
    expect(
      box(last).bottom,
      `${size.width} x ${size.height}: the last tab can be reached`,
    ).toBeLessThanOrEqual(body.bottom);
    last?.closest("[data-settings-nav]")?.scrollTo({ top: 0 });
  }
  expect(
    (nav()?.scrollHeight ?? 0) > (nav()?.clientHeight ?? 0),
    "at 960 x 640 the tabs scroll",
  ).toBe(true);
  await page.viewport(SIZES[0].width, SIZES[0].height);
  await stageAtRest();

  // Section: a card that arrives waits behind Settings.
  bridge.push("inf:cards", [first, second]);
  await expect.poll(pagerCount).toBe(3);
  await stageAtRest();
  expect(settingsCard(), "Settings stays in front of the card that arrived").not.toBeNull();

  // Section: typing in the message box keeps Settings shown.
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard("Which plan keeps billing in one release?");
  await expect.poll(() => messageBox()?.value).toBe("Which plan keeps billing in one release?");
  expect(settingsCard(), "Settings stays while the captain types").not.toBeNull();
  await userEvent.clear(messageBoxLocator());

  // Section: the minus hides Settings, and the gear brings it back on its section and scroll.
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  await expect.poll(selectedTab).toBe("Intelligence");
  const region = screen();
  if (!region) throw new Error("Settings drew no screen");
  await expect.poll(() => region.scrollHeight > region.clientHeight + 300).toBe(true);
  await drawnOut(region);
  region.scrollTop = 300;
  await expect.poll(() => region.scrollTop).toBe(300);
  await userEvent.click(
    page.getByRole("region", { name: "Settings", exact: true }).getByRole("button", {
      name: "Hide",
      exact: true,
    }),
  );
  await expect.poll(settingsCard).toBeNull();
  await stageAtRest();
  expect(pagerCount(), "Hide takes Settings off the stack").toBe(2);
  await openSettingsByGear();
  await expect.poll(selectedTab).toBe("Intelligence");
  await expect.poll(() => screen()?.scrollTop).toBe(300);

  // Section: the pager reaches Settings like any card.
  await userEvent.click(page.getByRole("button", { name: "Next card", exact: true }));
  await expect.poll(settingsCard).toBeNull();
  await stageAtRest();
  await userEvent.click(page.getByRole("button", { name: "Previous card", exact: true }));
  await expect.poll(settingsCard).not.toBeNull();
  await stageAtRest();
  await expect.poll(selectedTab).toBe("Intelligence");

  // Section: the first mate's show-settings moves Settings to the section it names, in place.
  bridge.push("inf:event", { type: "settings_shown", section: "usage" });
  await expect.poll(selectedTab).toBe("Usage");
  expect(pagerCount(), "the ask moved Settings in place, never a second one").toBe(3);

  // Section: Settings came up maximized from the gear, the pager and the
  // first mate's ask alike, and maximized it keeps the message box, unlike any other card.
  const restore = () => settingsRegion().getByRole("button", { name: RESTORE_LABEL, exact: true });
  const maximize = () =>
    settingsRegion().getByRole("button", { name: MAXIMIZE_LABEL, exact: true });
  await expect.element(restore()).toBeVisible();
  expect(document.documentElement.hasAttribute("data-card-maximized")).toBe(false);
  clearOfMessageBox("maximized");
  expect(
    shownBox().width,
    "maximized, Settings takes more than a Full card's width",
  ).toBeGreaterThan(1040);

  // Section: going to the main message keeps Settings maximized, since the message box is in sight.
  // ⌘L reaches the window as main's command push, as in the app.
  bridge.push("inf:keyboard:command", { command: "focus.main-message" });
  await expect
    .poll(() => document.activeElement === messageBox(), {
      message: "the message box takes the focus",
    })
    .toBe(true);
  await expect.element(restore()).toBeVisible();

  // Section: restored, Settings is a Full card; hidden and opened again, it is maximized again.
  await userEvent.click(restore());
  await expect.element(maximize()).toBeVisible();
  await stageAtRest();
  expect(shownBox().width, "restored, Settings is a Full card's width").toBeLessThanOrEqual(1040);
  await hideSettings();
  await stageAtRest();
  await openSettingsByGear();
  await expect.element(restore()).toBeVisible();
  await expect.poll(selectedTab).toBe("Usage");

  // Section: focus lost inside Settings stays Settings' own to give back, as
  // over the whole window: a row that asks a question disables its controls,
  // then takes focus back only while nothing else holds it (INF-459: Forget's
  // Keep secret left the keyboard in the message box).
  const find = nav()?.querySelector<HTMLInputElement>("input");
  if (!find) throw new Error("Settings drew no Find field");
  find.focus();
  find.disabled = true;
  await lostFocusLooked();
  expect(document.activeElement, "the message box leaves Settings' focus alone").toBe(
    document.body,
  );
  find.disabled = false;

  // Section: Esc nothing in Settings used hides it, maximized as it opens, in one press.
  (page.getByRole("tab", { name: "Usage", exact: true }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(settingsCard).toBeNull();
  expect(pagerCount()).toBe(2);
  await stageAtRest();

  // Section: a door that names a row lands on it once its setting is read. Its
  // switch is disabled until then, and the card in front takes focus with it as
  // it leaves: the Settings card once took that focus, and the row lost its
  // mark (INF-459, a card's button that opens the Infinitary command's row).
  // General is the section last left, since the development build's double
  // mount drops a landing on any other.
  await openSettingsByGear();
  await userEvent.click(page.getByRole("tab", { name: "General", exact: true }));
  await expect.poll(selectedTab).toBe("General");
  await userEvent.keyboard("{Escape}");
  await expect.poll(settingsCard).toBeNull();
  await stageAtRest();
  let read: () => void = () => {};
  const saved = new Promise<void>((resolve) => {
    read = resolve;
  });
  bridge.answer("inf:presence:get", async () => {
    await saved;
    return { startAtLogin: false, showInDock: true };
  });
  const choice = page
    .getByRole("region", { name: TITLES[0], exact: true })
    .getByRole("button", { name: /^Save for later/ });
  (choice.element() as HTMLElement).focus();
  // A key pressed there: focus lost by a person using keys goes to the card shown.
  await userEvent.keyboard("{Shift}");
  bridge.push("inf:event", {
    type: "settings_shown",
    section: "general",
    item: "start-at-login",
  });
  const row = () => document.querySelector<HTMLElement>('[data-setting="start-at-login"]');
  await expect.poll(() => row()?.getAttribute("data-setting-landed")).toBe("on");
  await stageAtRest();
  await expect.poll(() => choice.query()).toBeNull();
  await lostFocusLooked();
  read();
  await expect
    .poll(() => document.activeElement === row()?.querySelector('[role="switch"]'), {
      message: "the row's switch takes the focus",
    })
    .toBe(true);
  expect(row()?.getAttribute("data-setting-landed"), "the row stays marked").toBe("on");
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
