import { expect, type Locator, type Page } from "@playwright/test";
import { ACTIONS } from "../../src/shared/actions";
import { expectNoCard, showCard, shownCard, shownEntry } from "./stack";

/**
 * The first mate's hand-over cards as the journeys read them
 * (primitives/app-actions.md, "Hand over"): the card a line offers, worded by
 * the host's own offer from the value and what the window reads, the card
 * once it shows its one dismissal, and the way back from Settings, from
 * where it stands or once a card a press in it raised is answered.
 * The hand-over journeys import it: settings-handover-cards, device-sign-ins,
 * devices-ssh and view-home-only-cards.
 */

/** The card a hands line offers for this value, as the host words it; throws its refusal. */
export function offeredCard(
  action: keyof typeof ACTIONS,
  value: unknown,
  current: unknown,
  also?: unknown,
) {
  const parsed = ACTIONS[action].value.parse(value) as Record<string, unknown>;
  const offer = ACTIONS[action].offer?.(parsed, current, {
    platform: process.platform,
    ...(also === undefined ? {} : { also }),
  });
  if (!offer) throw new Error(`${action} offers a card`);
  return offer;
}

/**
 * The card for this offer, once it shows its one dismissal and no second one of the app's.
 * Another card may lead the stack, such as a new computer's own setup card, so it pages to it.
 */
export async function handoverCard(
  page: Page,
  offer: { title: string; decline: string },
): Promise<Locator> {
  await showCard(page, offer.title);
  const card = shownCard(page, offer.title);
  await expect(card.getByRole("button", { name: offer.decline, exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: "Decline", exact: true })).toHaveCount(0);
  return card;
}

/** Escape until the window is home again, each press closing what it holds. */
export async function leaveSettings(page: Page): Promise<void> {
  const settings = page.locator("[data-settings-column]");
  await expect
    .poll(async () => {
      if (await settings.count()) await page.keyboard.press("Escape");
      return settings.count();
    })
    .toBe(0);
}

/**
 * `leaveSettings` once the card titled `answered`, which a press in Settings
 * raised and the captain just answered, has given up the stage. Settings waits
 * behind that card and is not drawn there, so `leaveSettings` alone finds none
 * and returns, and Settings then covers what the journey reads next. The entry
 * after the card says whether Settings came back: another open card goes ahead
 * of it (`departureIndex`), such as a new computer's own setup card.
 */
export async function leaveSettingsAfter(page: Page, answered: string): Promise<void> {
  await expectNoCard(page, answered);
  // The answered card keeps the stage, hidden from `shownCard`, while it is not ready to read.
  const lingering = page.getByRole("region", { name: answered, exact: true, includeHidden: true });
  await expect(shownEntry(page).filter({ hasNot: lingering })).toHaveCount(1);
  await leaveSettings(page);
}
