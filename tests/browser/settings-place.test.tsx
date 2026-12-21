import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { RESTORE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { settingsRegion } from "./settingsCard";
import { answerStack, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Where Settings opens (the captain's ask: "give a settings in our settings
 * that toggles between [...] clicking the settings button opens either in
 * this new page or as a card. So a toggle between the upstream behavior and
 * our current new behavior"): Settings → Appearance moves open Settings
 * between the card and the whole window at once, on its section and scroll,
 * with the message box's words and the focus on the choice kept; over the
 * whole window the gear, the keys, the first mate's ask, Back and Esc work as
 * upstream's, and the choice is saved with the look.
 */

const TITLE = "Compare the two launch plans";
const DRAFT = "Which plan keeps billing in one release?";

const settingsCard = () => document.querySelector("[data-settings-card]");
/** Settings over the whole window: its screen in the stage, outside any card. */
const wholeWindow = () =>
  [...document.querySelectorAll<HTMLElement>('[data-screen-label="Settings"]')].find(
    (screen) => !screen.closest("[data-settings-card]"),
  ) ?? null;
const screen = () => document.querySelector<HTMLElement>('[data-screen-label="Settings"]');
const selectedTab = () =>
  document.querySelector('[data-screen-label="Settings"] [role="tab"][aria-selected="true"]')
    ?.textContent;
const placeRow = () => document.querySelector<HTMLElement>('[data-setting="settings-place"]');
const checkedPlace = () =>
  document.querySelector<HTMLInputElement>('input[name="settings-place"]:checked');
const placeFocused = () => checkedPlace() !== null && document.activeElement === checkedPlace();
const back = () => page.getByRole("button", { name: "Back", exact: true });
const gear = () => page.getByRole("button", { name: "Settings", exact: true });

test("Where Settings opens moves Settings between the card and the whole window", async () => {
  const home = subscribed(await seededHome({ titles: [TITLE] }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  let saved: Appearance = read;
  bridge.answer("inf:settings:appearance:get", () => saved);
  bridge.answer("inf:settings:appearance:set", (appearance) => {
    saved = appearance;
    return saved;
  });
  const preferences = home["inf:shell:preferences"];
  if (!preferences || typeof preferences === "function")
    throw new Error("The home reads no preferences");
  await page.viewport(1280, 800);
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await stageAtRest();

  // Section: a fresh install opens Settings as the card, with Card chosen.
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard(DRAFT);
  await userEvent.click(gear());
  await expect.poll(settingsCard).not.toBeNull();
  await stageAtRest();
  await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
  await expect.poll(() => checkedPlace()?.value).toBe("card");

  // Section: Whole window moves the open card over the whole window, on the same section and scroll.
  const region = screen();
  if (!region) throw new Error("Settings drew no screen");
  placeRow()?.scrollIntoView({ block: "center" });
  const scrolled = region.scrollTop;
  expect(scrolled, "the row sits below the section's top").toBeGreaterThan(0);
  await userEvent.click(
    page
      .getByRole("radiogroup", { name: "Where Settings opens", exact: true })
      .getByText("Whole window", { exact: true }),
  );
  await expect.poll(wholeWindow).not.toBeNull();
  expect(settingsCard(), "no Settings card is left on the stage").toBeNull();
  await expect.element(back()).toBeVisible();
  await expect.poll(selectedTab).toBe("Appearance");
  await expect.poll(() => wholeWindow()?.scrollTop).toBe(scrolled);
  await expect.poll(placeFocused, { message: "the chosen place keeps the focus" }).toBe(true);
  expect(checkedPlace()?.value).toBe("window");
  await expect.poll(() => saved.settingsPlace).toBe("window");

  // Section: Card by the keyboard moves it back to the card, maximized, with the draft kept.
  await userEvent.keyboard("{ArrowLeft}");
  await expect.poll(settingsCard).not.toBeNull();
  expect(wholeWindow(), "the whole window gave way to the card").toBeNull();
  await stageAtRest();
  await expect
    .element(settingsRegion().getByRole("button", { name: RESTORE_LABEL, exact: true }))
    .toBeVisible();
  await expect.poll(selectedTab).toBe("Appearance");
  await expect.poll(() => screen()?.scrollTop).toBe(scrolled);
  await expect.poll(placeFocused, { message: "the chosen place keeps the focus" }).toBe(true);
  expect(checkedPlace()?.value).toBe("card");
  await expect.poll(() => saved.settingsPlace ?? "card").toBe("card");
  expect(messageBox()?.value, "the message box keeps its words").toBe(DRAFT);

  // Section: over the whole window, Esc leaves Settings for the card and the draft it left.
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(wholeWindow).not.toBeNull();
  await expect.poll(placeFocused, { message: "the chosen place keeps the focus" }).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(screen).toBeNull();
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await expect.element(gear()).toBeVisible();
  expect(messageBox()?.value, "the message box keeps its words").toBe(DRAFT);

  // Section: ⌘, (main's command push, as in the app) opens the whole window with Back focused, and Back leaves it.
  bridge.push("inf:keyboard:command", { command: "settings.open" });
  await expect.poll(wholeWindow).not.toBeNull();
  await expect
    .poll(() => document.activeElement === back().element(), { message: "Back takes the focus" })
    .toBe(true);
  await userEvent.click(back());
  await expect.poll(screen).toBeNull();

  // Section: the first mate's show-settings opens the whole window on the section it names.
  bridge.push("inf:event", { type: "settings_shown", section: "usage" });
  await expect.poll(wholeWindow).not.toBeNull();
  await expect.poll(selectedTab).toBe("Usage");

  // Section: the first mate setting Card while Settings is open moves it to the card on its section.
  const asCard: ShellPreferences = {
    ...preferences,
    appearance: { ...saved, settingsPlace: undefined },
  };
  saved = asCard.appearance;
  bridge.push("inf:shell:preferences", asCard);
  await expect.poll(settingsCard).not.toBeNull();
  expect(wholeWindow()).toBeNull();
  await expect.poll(selectedTab).toBe("Usage");
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
