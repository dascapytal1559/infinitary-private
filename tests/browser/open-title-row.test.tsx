import { flushSync } from "react-dom";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { panelRail } from "../../src/renderer/src/plugins/panelRail";
import { railStore } from "../../src/renderer/src/plugins/railStore";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { openWindow } from "./window";

/**
 * The captain's asks for a rail panel's title row (INF-1366): an open panel
 * keeps short words of its own there, as Quotas would "2.01B tokens today",
 * and its content starts 4 px under the row's buttons, their pick of 0, 4 and
 * 8 on the task's card. A page leaves a panel's frame empty, so the test says
 * the words for Activity, whose title row holds only the chevron, as Quotas' does.
 */

const panel = () => document.querySelector<HTMLElement>('[data-side-panel="activity"]');
const piece = (selector: string) => {
  const element = panel()?.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`The Activity panel draws no ${selector}`);
  return element;
};
const box = (selector: string) => piece(selector).getBoundingClientRect();
const CHEVRON = "[data-side-panel-chevron]";
const WORDS = "[data-side-panel-compact]";

test("an open panel keeps its marked words in its title row, and its content starts 4 px under the buttons", async () => {
  await page.viewport(1280, 800);
  await openWindow(fakeBridge(subscribed(freshHome())));
  await expect.poll(panel).not.toBeNull();
  flushSync(() => {
    if (railStore.isCollapsed("activity")) railStore.toggleCollapsed("activity");
  });
  await expect.poll(() => panel()?.querySelector("[data-side-panel-body]")).not.toBeNull();
  expect(box("[data-side-panel-body]").top - box(CHEVRON).bottom).toBe(4);
  const title = box("header > span").left;
  const chevron = box(CHEVRON).left;

  flushSync(() =>
    panelRail.summarize("activity", [
      { text: "2.01B tokens today", whileOpen: true },
      { text: "1 working" },
    ]),
  );
  expect(piece(WORDS).textContent).toBe("2.01B tokens today");
  expect(piece(WORDS).scrollWidth, "the words fit a rail whole").toBe(piece(WORDS).clientWidth);

  // Words too long for the row are cut there; the title and the chevron keep their places.
  flushSync(() => panelRail.summarize("activity", [{ text: "W".repeat(32), whileOpen: true }]));
  expect(piece(WORDS).scrollWidth).toBeGreaterThan(piece(WORDS).clientWidth);
  expect(box("header > span").left).toBe(title);
  expect(box(CHEVRON).left).toBe(chevron);
  expect(box(WORDS).right).toBeLessThanOrEqual(chevron);

  // A collapsed row keeps the 40 px the rail stacks its headers by.
  flushSync(() => railStore.toggleCollapsed("activity"));
  expect(box("header").height).toBe(40);
});
