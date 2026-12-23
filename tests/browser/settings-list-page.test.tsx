import type { ProgramsView } from "@shared/programs";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { listedForkFeatures } from "../../src/shared/forkFeatures";
import reading from "../fixtures/programs-reading.json";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

/**
 * The captain: "what we would really like is a list plus detail view", for
 * "registry type of pages", and the plan they approved for it: an overview
 * while nothing is open, the open entry beside its list or in its place where
 * there is no room, the last one open kept while the app runs, the list one
 * Tab stop with arrows, Esc closing the entry and not Settings, and an asked-for
 * read holding the page as it was until its answer (docs/renderer.md, "List
 * pages"). Every feature works from the keyboard (AGENTS.md).
 *
 * Layer: the real window, since focus, room and scrolling are the browser's
 * own. Data: this repository's FORK.md, and a reading the installed programs
 * list made (src/core/programs/programsList.integration.test.ts).
 */

const FEATURES = listedForkFeatures();
const one = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-list-group] [data-list-row]")];
const focusedRow = () => document.activeElement?.getAttribute("data-list-row") ?? null;
const openRow = () => one('[data-list-row][aria-current="true"]')?.getAttribute("data-list-row");
const heading = () => one("[data-list-entry] h2")?.textContent;

test("a list page opens entries beside its list or over it, by pointer and by keys, and keeps its place", async () => {
  let answerRead: (view: ProgramsView) => void = () => {};
  const view = (change: Partial<typeof reading> = {}): ProgramsView => ({
    installed: true,
    reading: { ...reading, ...change } as NonNullable<ProgramsView["reading"]>,
    failedAt: null,
  });
  let slow = false;
  const bridge = fakeBridge({
    ...freshHome(),
    "inf:programs:list": () =>
      slow
        ? new Promise<ProgramsView>((resolve) => {
            answerRead = resolve;
          })
        : view(),
  });
  await page.viewport(1200, 800);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  const openTab = (name: string) => userEvent.click(tabs.getByRole("tab", { name, exact: true }));

  await openTab("Features");
  const [first, second, third] = rows().map((row) => row.dataset.listRow ?? "");
  expect(rows()).toHaveLength(FEATURES.length);
  expect(openRow()).toBeUndefined();
  expect(heading()).toBe(`${FEATURES.length} features`);

  // "first row within 110 px of the title bar", which the page starts under.
  const top = (selector: string) => one(selector)?.getBoundingClientRect().top ?? Number.NaN;
  expect(top("[data-list-group] [data-list-row]") - top("[data-list-page]")).toBeLessThan(110);

  // A click opens the entry with what it does and its Why, and the list stays.
  const feature = FEATURES.find(({ id }) => id === second);
  await userEvent.click(rows()[1] as HTMLElement);
  await expect.poll(heading).toBe(feature?.name);
  expect(openRow()).toBe(second);
  const entry = one("[data-list-entry]")?.textContent?.replaceAll("`", "");
  expect(entry).toContain(feature?.summary.replaceAll("`", ""));
  expect(entry).toContain(feature?.why.replaceAll("`", ""));

  // The arrows open as they go, and the list is one Tab stop.
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(openRow).toBe(third);
  expect(focusedRow()).toBe(third);
  await userEvent.keyboard("{Home}");
  await expect.poll(openRow).toBe(first);
  expect(
    rows()
      .filter((row) => row.tabIndex === 0)
      .map((row) => row.dataset.listRow),
  ).toEqual([first]);

  // Another page and back finds the entry it was left on.
  await openTab("General");
  await openTab("Features");
  await expect.poll(openRow).toBe(first);

  // Find narrows the list alone; Esc empties it, then closes the entry, and Settings stays.
  const find = page.getByRole("searchbox", { name: `Find in ${FEATURES.length} features` });
  await userEvent.click(find);
  await userEvent.keyboard("suns");
  await expect.poll(() => rows().map((row) => row.dataset.listRow)).toContain("project-suns");
  expect(rows().length).toBeLessThan(FEATURES.length);
  expect(openRow() ?? heading()).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => rows().length).toBe(FEATURES.length);
  await expect.poll(openRow).toBe(first);
  await userEvent.keyboard("{Escape}");
  await expect.poll(openRow).toBeUndefined();
  await expect.poll(focusedRow).toBe(first);
  expect(one("[data-list-page]")).not.toBeNull();

  // With no room for both, the entry takes the list's place and Back gives it back.
  await page.viewport(820, 700);
  await expect.poll(() => one("[data-list-entry]")).toBeNull();
  await userEvent.keyboard("{ArrowDown}");
  expect(focusedRow()).toBe(second);
  expect(one("[data-list-entry]")).toBeNull();
  await userEvent.keyboard("{Enter}");
  await expect.poll(heading).toBe(feature?.name);
  expect(one("[data-list-pane]")).toBeNull();
  expect(document.activeElement).toBe(one("[data-list-back]"));
  await userEvent.keyboard("{Enter}");
  await expect.poll(focusedRow).toBe(second);
  expect(one("[data-list-entry]")).toBeNull();

  // An asked-for read holds the page, unpressable, and its answer comes in one step.
  await page.viewport(1200, 800);
  await openTab("Programs");
  await expect.poll(heading).toBe("16 programs");
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  await expect.element(refresh).toHaveAttribute("aria-busy", "false");
  slow = true;
  await userEvent.click(refresh);
  await expect.poll(() => one("[data-list-scroll]")?.inert).toBe(true);
  await expect.element(refresh).toHaveAttribute("aria-busy", "true");
  // The waiting control's own arrow turns, lit, and no ring stands beside it:
  // a ring around the borderless button read as a stray arc (a redesign the
  // captain asked for, 2026-12-23).
  const glyph = one("[data-list-action] svg") as SVGElement;
  const probe = document.body.appendChild(document.createElement("span"));
  probe.style.color = "var(--accent)";
  const lit = getComputedStyle(probe).color;
  probe.remove();
  await expect.poll(() => getComputedStyle(glyph).color).toBe(lit);
  const turn = getComputedStyle(glyph).transform;
  await expect.poll(() => getComputedStyle(glyph).transform).not.toBe(turn);
  expect(getComputedStyle(one("[data-list-action]") as Element, "::after").content).toBe("none");
  expect(heading()).toBe("16 programs");
  expect(rows().length).toBeGreaterThan(15);
  answerRead(view({ count: 15 }));
  await expect.poll(heading).toBe("15 programs");
  expect(one("[data-list-scroll]")?.inert).toBe(false);

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
