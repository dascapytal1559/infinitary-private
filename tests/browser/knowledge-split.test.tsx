import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  KNOWLEDGE_SPLIT_KEY_STEP_PX,
  KNOWLEDGE_SPLIT_STORAGE_KEY,
  MIN_KNOWLEDGE_INSPECTOR_PX,
  MIN_KNOWLEDGE_LIST_PX,
} from "../../src/renderer/src/settings/knowledgeSplit";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

/**
 * The captain: "split go 3-9. allow adjustment" (docs/knowledge.md,
 * "Settings → Knowledge"). Verifies the real Settings → Knowledge page in
 * Chromium: default 3:9 (25% / 75%) column widths, pointer drag with live
 * resize and bounds clamping, keyboard resize and Enter/double-click reset,
 * RTL direction reversal, narrow single-column collapse, and persistence
 * across closing and reopening the Knowledge tab.
 */

const one = <T extends Element>(selector: string) => document.querySelector<T>(selector);
const rect = (selector: string) => {
  const el = one<HTMLElement>(selector);
  if (!el) throw new Error(`Missing ${selector}`);
  return el.getBoundingClientRect();
};

test("Settings → Knowledge defaults to a 3-9 split, resizes by drag and keyboard, respects RTL and narrow windows, and keeps the adjusted width", async () => {
  window.localStorage.removeItem(KNOWLEDGE_SPLIT_STORAGE_KEY);
  await page.viewport(1400, 900);
  const bridge = fakeBridge(freshHome());
  await openWindow(bridge);

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  await expect.element(tabs).toBeVisible();
  await userEvent.click(tabs.getByRole("tab", { name: "Knowledge", exact: true }));

  const divider = page.getByRole("separator", { name: "Resize list and inspector", exact: true });
  await expect.element(divider).toBeVisible();
  await expect.element(divider).toHaveAttribute("aria-orientation", "vertical");
  await expect.element(divider).toHaveAttribute("aria-valuenow", "25");

  // Default 3-9 split: list pane takes 25% of the body width, inspector 75%.
  const bodyRect = rect("[data-knowledge-split]");
  const defaultPane = rect("[data-knowledge-pane]");
  const defaultInspector = rect("[data-knowledge-aside]");
  expect(defaultPane.width).toBeCloseTo(bodyRect.width * 0.25, 0);
  expect(defaultInspector.width).toBeCloseTo(bodyRect.width * 0.75, 0);

  // Dragging the divider 180 px rightward widens the list pane and narrows the inspector.
  const dividerBox = rect("[data-knowledge-divider]");
  const bodyEl = one<HTMLElement>("[data-knowledge-split]") as HTMLElement;
  const dragDelta = 180;
  await userEvent.dragAndDrop(divider, bodyEl, {
    sourcePosition: { x: dividerBox.width / 2, y: dividerBox.height / 2 },
    targetPosition: {
      x: dividerBox.x + dividerBox.width / 2 + dragDelta - bodyRect.x,
      y: dividerBox.y + dividerBox.height / 2 - bodyRect.y,
    },
    steps: 8,
  });

  const expectedDraggedWidth = defaultPane.width + dragDelta;
  await expect
    .poll(() => rect("[data-knowledge-pane]").width)
    .toBeCloseTo(expectedDraggedWidth, -1);
  const draggedPaneWidth = rect("[data-knowledge-pane]").width;
  expect(rect("[data-knowledge-aside]").width).toBeCloseTo(bodyRect.width - draggedPaneWidth, 0);
  expect(one("[data-knowledge-resizing]")).toBeNull();
  expect(one("[data-knowledge-divider]")?.hasAttribute("data-dragging")).toBe(false);

  // Saved in localStorage and restored when leaving and returning to Knowledge.
  const savedAfterDrag = Number(window.localStorage.getItem(KNOWLEDGE_SPLIT_STORAGE_KEY));
  expect(savedAfterDrag).toBeCloseTo(draggedPaneWidth / bodyRect.width, 2);

  await userEvent.click(tabs.getByRole("tab", { name: "Appearance", exact: true }));
  await expect.poll(() => one("[data-knowledge-divider]")).toBeNull();
  await userEvent.click(tabs.getByRole("tab", { name: "Knowledge", exact: true }));
  await expect.element(divider).toBeVisible();
  await expect.poll(() => rect("[data-knowledge-pane]").width).toBeCloseTo(draggedPaneWidth, 0);

  // Keyboard resize: ArrowRight/ArrowLeft step by 16 px, Home/End hit readable bounds, Enter resets.
  const dividerEl = one<HTMLElement>("[data-knowledge-divider]") as HTMLElement;
  dividerEl.focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect
    .poll(() => rect("[data-knowledge-pane]").width)
    .toBeCloseTo(draggedPaneWidth + KNOWLEDGE_SPLIT_KEY_STEP_PX, 0);

  await userEvent.keyboard("{Home}");
  await expect
    .poll(() => rect("[data-knowledge-pane]").width)
    .toBeCloseTo(MIN_KNOWLEDGE_LIST_PX, 0);

  await userEvent.keyboard("{End}");
  await expect
    .poll(() => rect("[data-knowledge-aside]").width)
    .toBeCloseTo(MIN_KNOWLEDGE_INSPECTOR_PX, 0);

  await userEvent.keyboard("{Enter}");
  await expect.poll(() => rect("[data-knowledge-pane]").width).toBeCloseTo(defaultPane.width, 0);
  expect(window.localStorage.getItem(KNOWLEDGE_SPLIT_STORAGE_KEY)).toBeNull();

  // Double-clicking the divider after a keyboard adjustment also resets to 3-9.
  await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
  await expect
    .poll(() => rect("[data-knowledge-pane]").width)
    .toBeCloseTo(defaultPane.width + 3 * KNOWLEDGE_SPLIT_KEY_STEP_PX, 0);
  await userEvent.dblClick(divider);
  await expect.poll(() => rect("[data-knowledge-pane]").width).toBeCloseTo(defaultPane.width, 0);
  expect(window.localStorage.getItem(KNOWLEDGE_SPLIT_STORAGE_KEY)).toBeNull();

  // RTL: ArrowLeft widens the list pane (placed on the right) and ArrowRight narrows it.
  document.documentElement.dir = "rtl";
  try {
    (one<HTMLElement>("[data-knowledge-divider]") as HTMLElement).focus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect
      .poll(() => rect("[data-knowledge-pane]").width)
      .toBeCloseTo(defaultPane.width + KNOWLEDGE_SPLIT_KEY_STEP_PX, 0);
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => rect("[data-knowledge-pane]").width).toBeCloseTo(defaultPane.width, 0);
  } finally {
    document.documentElement.dir = "ltr";
  }

  // Keep a wider split, collapse under 720 px (divider hides), then widen back and confirm it returns.
  (one<HTMLElement>("[data-knowledge-divider]") as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
  const widenedWidth = defaultPane.width + 4 * KNOWLEDGE_SPLIT_KEY_STEP_PX;
  await expect.poll(() => rect("[data-knowledge-pane]").width).toBeCloseTo(widenedWidth, 0);

  await page.viewport(760, 900);
  await expect.poll(() => one("[data-knowledge-browser]")?.hasAttribute("data-narrow")).toBe(true);
  expect(one("[data-knowledge-divider]")).toBeNull();

  await page.viewport(1400, 900);
  await expect.poll(() => one("[data-knowledge-browser]")?.hasAttribute("data-narrow")).toBe(false);
  await expect.element(divider).toBeVisible();
  await expect.poll(() => rect("[data-knowledge-pane]").width).toBeCloseTo(widenedWidth, 0);

  window.localStorage.removeItem(KNOWLEDGE_SPLIT_STORAGE_KEY);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
