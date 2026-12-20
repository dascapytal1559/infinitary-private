import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";

/** The Settings card's own region on the stage, named by its title. */
export const settingsRegion = () => page.getByRole("region", { name: "Settings", exact: true });

/**
 * Hides the Settings card with its Hide (the card's minus), the way a person
 * leaves Settings now that it is a card on the stage (docs/renderer.md,
 * "Settings on the stage"), and waits until it is gone.
 */
export async function hideSettings(): Promise<void> {
  await userEvent.click(settingsRegion().getByRole("button", { name: "Hide", exact: true }));
  await expect.poll(() => document.querySelector("[data-settings-card]")).toBeNull();
}
