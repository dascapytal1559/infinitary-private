import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { hideSettings, settingsRegion } from "./settingsCard";
import { openWindow } from "./window";

test("someone who reduces motion on their Mac sees why Firstmate holds still, and only then", async () => {
  await commands.emulateReducedMotion("no-preference");
  await openWindow(fakeBridge(freshHome()));
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  const badge = page.getByRole("button", { name: "Reduced motion", exact: true });
  // The explanation the badge opens.
  const panel = page.getByRole("tooltip");

  await expect.element(settings).toBeVisible();
  await expect.element(badge).not.toBeInTheDocument();

  await commands.emulateReducedMotion("reduce");
  await expect.element(badge).toBeVisible();

  await expect.element(panel).not.toBeInTheDocument();
  await userEvent.hover(badge);
  await expect.element(panel).toBeVisible();
  await userEvent.unhover(badge);
  await expect.element(panel).not.toBeInTheDocument();

  await userEvent.click(badge);
  await userEvent.unhover(badge);
  await expect.element(panel).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(panel).not.toBeInTheDocument();

  // Settings is a card on the stage (INF-330's plan): the top bar, badge included, stays.
  await userEvent.click(settings);
  await expect.element(settingsRegion()).toBeVisible();
  await expect.element(badge).toBeVisible();
  await hideSettings();

  await commands.emulateReducedMotion("no-preference");
  await expect.element(settings).toBeVisible();
  await expect.element(badge).not.toBeInTheDocument();
});
