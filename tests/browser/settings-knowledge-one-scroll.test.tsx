import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * The captain: "we got a double scroll-bar situation in settings-as-a-card,
 * in knowledge list view div and settings content div". In the Settings card
 * the Knowledge page fits the card's room, so its list of rules scrolls
 * and the Settings screen around it does not, at the laptop window and the
 * smallest one.
 *
 * Layer: the real window drawn on a seeded home holding a page of rules.
 */

const SIZES = [
  { width: 1280, height: 800 },
  { width: 960, height: 640 },
] as const;

const one = <T extends Element>(selector: string) =>
  document.querySelector<T>(`${SHOWN_ENTRY} ${selector}`);
const scrolls = (element: HTMLElement | null) => {
  if (!element) throw new Error("nothing drawn to measure");
  return element.scrollHeight > element.clientHeight;
};

test("Settings → Knowledge in the Settings card scrolls its list alone", async () => {
  const bridge = fakeBridge(subscribed(await seededHome()));
  await page.viewport(SIZES[0].width, SIZES[0].height);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  await userEvent.click(tabs.getByRole("tab", { name: "Knowledge", exact: true }));
  await expect.poll(() => one("[data-list-pane] [data-list-row]")).not.toBeNull();

  for (const { width, height } of SIZES) {
    const size = `${width} x ${height}`;
    await page.viewport(width, height);
    await stageAtRest();
    expect(scrolls(one("[data-list-pane] [data-list-scroll]")), `${size}: the list scrolls`).toBe(
      true,
    );
    expect(
      scrolls(one('[data-screen-label="Settings"]')),
      `${size}: the Settings screen does not`,
    ).toBe(false);
  }
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
