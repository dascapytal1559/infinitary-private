import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * The captain's ask, "Let me adjust the spacing between panels": Settings →
 * Appearance → Panel spacing sets the gap between panels on both rails as the
 * slider moves, starts at the rails' own 12 px so nothing moves until it is
 * changed, is saved with the look, and follows a change the first mate made.
 */

const rail = (side: "left" | "right") =>
  document.querySelector<HTMLElement>(`[data-rail="${side}"]`);
const gaps = () =>
  (["left", "right"] as const).map((side) => {
    const element = rail(side);
    return element ? getComputedStyle(element).rowGap : null;
  });
const slider = () => page.getByRole("slider", { name: "Panel spacing", exact: true });

test("Panel spacing sets the gap between rail panels, saves it and follows the first mate", async () => {
  const home = subscribed(freshHome());
  const bridge = fakeBridge(home);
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
  await stageAtRest();
  expect(gaps(), "a look that never chose a spacing keeps the rails' own").toEqual([
    "12px",
    "12px",
  ]);

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
  await expect.element(slider()).toHaveValue("12");
  await expect.element(page.getByText("12 px", { exact: true })).toBeVisible();

  // Eight steps down from 12 by the keyboard, as every feature works from it.
  (slider().element() as HTMLInputElement).focus();
  for (let step = 0; step < 8; step++) await userEvent.keyboard("{ArrowLeft}");
  await expect.element(slider()).toHaveValue("4");
  await expect.poll(gaps).toEqual(["4px", "4px"]);
  await expect.poll(() => saved.panelSpacing).toBe(4);

  // The first mate's change arrives as a pushed look.
  const spaced: ShellPreferences = { ...preferences, appearance: { ...saved, panelSpacing: 20 } };
  saved = spaced.appearance;
  bridge.push("inf:shell:preferences", spaced);
  await expect.element(slider()).toHaveValue("20");
  await expect.poll(gaps).toEqual(["20px", "20px"]);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
