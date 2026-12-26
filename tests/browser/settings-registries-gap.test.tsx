import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

// INF-570's approved plan, the captain's reply on its group question: "Can we
// reorder it to the bottom with a gap?" Runbooks, Automation, Programs,
// Knowledge and Features stand last in the tab column with 16 px of room above
// Runbooks. Upstream's own groups start at Projects and Integrations, 16 px over
// the column's 2 px (INF-17677's picks), and every other pair keeps the 2 px.
const GROUP_ROOM_PX = 16;
const TAB_GAP_PX = 2;
const ROOM_ABOVE: Readonly<Record<string, number>> = {
  Runbooks: GROUP_ROOM_PX,
  Projects: 16 + TAB_GAP_PX,
  Integrations: 16 + TAB_GAP_PX,
};

test("Settings' tab column leaves 16 px of room above Runbooks, the first of the group at its bottom", async () => {
  const home = freshHome();
  const bridge = fakeBridge(home);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  await expect.element(tabs).toBeVisible();

  const drawn = [...tabs.element().querySelectorAll<HTMLElement>('[role="tab"]')];
  const labels = drawn.map((tab) => tab.textContent ?? "");
  const runbooks = labels.indexOf("Runbooks");
  expect(runbooks, "Runbooks is offered and not the first tab").toBeGreaterThan(0);
  expect(labels.slice(runbooks, runbooks + 2)).toEqual(["Runbooks", "Automation"]);
  expect(labels.at(-1)?.startsWith("Features"), "Features ends the column").toBe(true);

  // Layout pixels: the Settings card can be drawn scaled, which a client rect would carry.
  const gaps = drawn.slice(1).map((tab, at) => {
    const above = drawn[at];
    const bottom = (above?.offsetTop ?? 0) + (above?.offsetHeight ?? 0);
    return [`${labels[at]} → ${labels[at + 1]}`, tab.offsetTop - bottom] as const;
  });
  expect(gaps).toEqual(
    gaps.map(([pair], at) => [pair, ROOM_ABOVE[labels[at + 1] ?? ""] ?? TAB_GAP_PX]),
  );
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
