import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  LIST_WIDTH_KEY,
  LIST_WIDTH_PX,
  LIST_WIDTH_STEP_PX,
  MIN_ENTRY_PX,
  MIN_LIST_PX,
} from "../../src/renderer/src/settings/listWidth";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

/**
 * The captain: "allow list width to be draggable", and the plan they approved
 * for it: one width for every list page, kept by the window, that a narrow
 * window shows less of without forgetting, moved by the pointer or by keys in
 * either direction of reading (docs/renderer.md, "List pages").
 *
 * Layer: the real window, since a drag, a page's width and right-to-left are
 * the browser's own. Features and Knowledge stand for the pages that share it.
 */

const box = (selector: string) => {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element.getBoundingClientRect();
};
const list = () => box("[data-list-pane]").width;
const kept = () => window.localStorage.getItem(LIST_WIDTH_KEY);
const near = (width: () => number, px: number) => expect.poll(width).toBeCloseTo(px, 0);

test("one width for every list page, set by dragging or keys, kept across pages and narrow windows", async () => {
  await page.viewport(1400, 900);
  const bridge = fakeBridge(freshHome());
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  const openTab = (name: string) => userEvent.click(tabs.getByRole("tab", { name, exact: true }));
  const divider = page.getByRole("separator", { name: "Resize the list", exact: true });

  await openTab("Features");
  await expect.element(divider).toHaveAttribute("aria-valuenow", String(LIST_WIDTH_PX));
  await near(list, LIST_WIDTH_PX);

  // The pointer holds the edge where it took it, and the width is kept once it lets go.
  const edge = box("[data-list-divider]");
  await userEvent.dragAndDrop(divider, page.elementLocator(document.body), {
    sourcePosition: { x: edge.width / 2, y: edge.height / 2 },
    targetPosition: { x: edge.x + edge.width / 2 + 120, y: edge.y + edge.height / 2 },
    steps: 8,
  });
  await near(list, LIST_WIDTH_PX + 120);
  expect(kept()).toBe(String(LIST_WIDTH_PX + 120));

  await openTab("Knowledge");
  await near(() => box("[data-knowledge-pane]").width, LIST_WIDTH_PX + 120);
  await openTab("Features");
  await near(list, LIST_WIDTH_PX + 120);

  const focusEdge = () => document.querySelector<HTMLElement>("[data-list-divider]")?.focus();
  focusEdge();
  await userEvent.keyboard("{ArrowRight}");
  await near(list, LIST_WIDTH_PX + 120 + LIST_WIDTH_STEP_PX);
  await userEvent.keyboard("{Home}");
  await near(list, MIN_LIST_PX);
  await userEvent.keyboard("{End}");
  await near(() => box("[data-list-entry]").width, MIN_ENTRY_PX);
  await userEvent.keyboard("{Enter}");
  await near(list, LIST_WIDTH_PX);
  expect(kept()).toBeNull();

  document.documentElement.dir = "rtl";
  try {
    await userEvent.keyboard("{ArrowLeft}");
    await near(list, LIST_WIDTH_PX + LIST_WIDTH_STEP_PX);
    const mirrored = box("[data-list-divider]");
    await userEvent.dragAndDrop(divider, page.elementLocator(document.body), {
      sourcePosition: { x: mirrored.width / 2, y: mirrored.height / 2 },
      targetPosition: { x: mirrored.x + mirrored.width / 2 - 40, y: mirrored.y + 60 },
      steps: 4,
    });
    await near(list, LIST_WIDTH_PX + LIST_WIDTH_STEP_PX + 40);
  } finally {
    document.documentElement.dir = "ltr";
  }
  await userEvent.dblClick(divider);
  await near(list, LIST_WIDTH_PX);

  // Room for both sides, yet not for this width: it shows less and keeps what was set.
  focusEdge();
  await userEvent.keyboard("{End}");
  await near(() => box("[data-list-entry]").width, MIN_ENTRY_PX);
  const wide = list();
  await page.viewport(1100, 900);
  await near(() => box("[data-list-entry]").width, MIN_ENTRY_PX);
  expect(list()).toBeLessThan(wide);
  await page.viewport(820, 900);
  await expect.poll(() => document.querySelector("[data-list-divider]")).toBeNull();
  await page.viewport(1400, 900);
  await near(list, wide);

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
