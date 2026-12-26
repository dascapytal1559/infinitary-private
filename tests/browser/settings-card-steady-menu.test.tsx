import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MAXIMIZE_LABEL, RESTORE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { freshHome, offeredSettingsSections, subscribed } from "./freshHome";
import { drawnOut } from "./settingsCard";
import { SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * The captain: "the left menu scrolls slightly when we scroll the right
 * content ... Make sure it's really polished please." In the Settings card a
 * wheel moves only the part under the pointer. Over a section, the part under
 * the pointer scrolls, to its top and bottom edges and past them, and the tab
 * column stays where it rests: the section itself, or on a list page
 * (ListPage.tsx) its list or open entry, which each scroll on their own. Over
 * the tab column or its Find field, the section stays where it is, whether
 * or not the column is tall enough to scroll. At the smallest window, the
 * laptop window, a large window and maximized.
 *
 * Layer: the real window on the fresh home, scrolled by real wheel events.
 */

const VIEWS = [
  { width: 960, height: 640, maximized: false },
  { width: 1280, height: 800, maximized: false },
  { width: 1920, height: 1200, maximized: false },
  { width: 1920, height: 1200, maximized: true },
] as const;

const shown = (selector: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`${SHOWN_ENTRY} ${selector}`);
  if (!element) throw new Error(`Settings drew no ${selector}`);
  return element;
};
const screen = () => shown('[data-screen-label="Settings"]');
const menu = () => shown("[data-settings-nav]");
const findField = () => shown("[data-settings-nav] input");

const frame = () => new Promise((done) => requestAnimationFrame(done));
/** Waits until no scroll position in the window changes for five frames. */
async function scrollsSettled(): Promise<void> {
  let held = 0;
  let last = [...scrollPlaces().values()].join(" ");
  while (held < 5) {
    await frame();
    const now = [...scrollPlaces().values()].join(" ");
    held = now === last ? held + 1 : 0;
    last = now;
  }
}

/** Every scrolled box in the window, the page's own included, and where it stands. */
function scrollPlaces(): Map<Element, string> {
  const places = new Map<Element, string>();
  for (const element of [document.documentElement, ...document.querySelectorAll("body *")]) {
    if (element.scrollTop !== 0 || element.scrollLeft !== 0)
      places.set(element, `${element.scrollLeft},${element.scrollTop}`);
  }
  return places;
}

/** The boxes whose scroll position changed between two readings. */
function moved(before: Map<Element, string>, after: Map<Element, string>): Element[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter(
    (element) => before.get(element) !== after.get(element),
  );
}

const named = (element: Element) =>
  element === screen()
    ? "the Settings screen"
    : element === menu()
      ? "the tab column"
      : `${element.tagName.toLowerCase()}${[...element.attributes].map((a) => `[${a.name}]`).join("")}`;

/**
 * Wheels `by` over `target`, then names every box other than `own` whose
 * scroll position changed, and how far the tab column moved on the window.
 */
async function wheel(
  target: HTMLElement,
  by: number,
  own: HTMLElement,
): Promise<{ others: string[]; menuMoved: number }> {
  // The pointer goes there first: Playwright scrolls a part it hovers into
  // view, which is its own move, not the wheel's.
  await userEvent.hover(target);
  await scrollsSettled();
  const before = scrollPlaces();
  const menuTop = menu().getBoundingClientRect().top;
  await userEvent.wheel(target, { delta: { y: by } });
  await scrollsSettled();
  return {
    others: moved(before, scrollPlaces())
      .filter((element) => element !== own)
      .map(named),
    menuMoved: menu().getBoundingClientRect().top - menuTop,
  };
}

/**
 * The box a wheel at the screen's centre scrolls: the nearest box under that
 * point, inside the screen, with room to scroll, or else the screen itself.
 * The centre stands over the section, right of the tab column.
 */
function partUnderCentre(): HTMLElement {
  const box = screen().getBoundingClientRect();
  let element = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  while (element instanceof HTMLElement && element !== screen()) {
    const { overflowY } = getComputedStyle(element);
    if (/auto|scroll/.test(overflowY) && element.scrollHeight > element.clientHeight)
      return element;
    element = element.parentElement;
  }
  return screen();
}

/**
 * Strokes the shown section's part under the screen's centre: over it down
 * past its bottom edge and back up past its top, then over the tab column and
 * its Find field with that part half way down. Says whether it scrolls at all.
 */
async function strokeSection(where: string): Promise<boolean> {
  await drawnOut(screen());
  await scrollsSettled();
  const scroller = partUnderCentre();
  await drawnOut(scroller);
  const room = scroller.scrollHeight - scroller.clientHeight;

  const downs = Math.min(3, Math.ceil(room / scroller.clientHeight)) + 1;
  for (let step = 0; step < downs; step += 1) {
    const stroke = await wheel(scroller, scroller.clientHeight, scroller);
    expect(stroke, `${where}: wheel down over the section, stroke ${step + 1}`).toEqual({
      others: [],
      menuMoved: 0,
    });
  }
  const bottom = await wheel(scroller, room + scroller.clientHeight, scroller);
  expect(bottom, `${where}: wheel past the section's bottom edge`).toEqual({
    others: [],
    menuMoved: 0,
  });
  // Within a pixel: its height rounds to whole pixels, its scroll does not.
  expect(scroller.scrollTop, `${where}: the section reached its bottom`).toBeGreaterThanOrEqual(
    room - 1,
  );
  const top = await wheel(scroller, -(room + scroller.clientHeight), scroller);
  expect(top, `${where}: wheel past the section's top edge`).toEqual({
    others: [],
    menuMoved: 0,
  });
  expect(scroller.scrollTop, `${where}: the section reached its top`).toBe(0);

  // Over the tab column and its Find field the section stays where it is;
  // only the column itself may move.
  if (room > 0) {
    scroller.scrollTop = Math.floor(room / 2);
    await scrollsSettled();
    for (const [name, target, strokes] of [
      ["the tab column", menu(), [-400, 400, 400, -400]],
      ["the Find field", findField(), [-400, 400]],
    ] as const) {
      menu().scrollTop = 0;
      for (const by of strokes) {
        const stroke = await wheel(target, by, menu());
        expect(stroke.others, `${where}: wheel ${by < 0 ? "up" : "down"} over ${name}`).toEqual([]);
      }
    }
  }
  menu().scrollTop = 0;
  return room > 0;
}

test("a wheel in the Settings card moves only the part under the pointer", {
  // Five times the fastest run on the checks' Linux machine, 251 s (docs/test-cohorts.md, "Budgets").
  // Each wheel waits for drawn frames. A run held at utility priority, as a crewmate's is on a Mac
  // (src/core/utilityQos.ts), can have its frames' timers delayed by macOS, and has taken 713 s.
  timeout: 1_255_000,
}, async () => {
  const home = subscribed(freshHome());
  const bridge = fakeBridge(home);
  await page.viewport(VIEWS[0].width, VIEWS[0].height);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await stageAtRest();
  // Settings opens maximized (the captain: "always open ... as a maximized
  // card"), so the card is restored for the views below that are not.
  await userEvent.click(page.getByRole("button", { name: RESTORE_LABEL, exact: true }));
  await expect
    .element(page.getByRole("button", { name: MAXIMIZE_LABEL, exact: true }))
    .toBeVisible();
  await stageAtRest();
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  const open = (label: string) =>
    userEvent.click(tabs.getByRole("tab", { name: label, exact: true }));
  const sections = offeredSettingsSections(home);
  let sectionsThatScroll = 0;

  for (const view of VIEWS) {
    await page.viewport(view.width, view.height);
    await stageAtRest();
    if (view.maximized) {
      await userEvent.click(page.getByRole("button", { name: MAXIMIZE_LABEL, exact: true }));
      await expect
        .element(page.getByRole("button", { name: RESTORE_LABEL, exact: true }))
        .toBeVisible();
      await stageAtRest();
    }
    const at = `${view.width} x ${view.height}${view.maximized ? " maximized" : ""}`;
    for (const { label } of sections) {
      await open(label);
      if (await strokeSection(`${at}, ${label}`)) sectionsThatScroll += 1;
    }
    if (view.maximized) {
      await userEvent.click(page.getByRole("button", { name: RESTORE_LABEL, exact: true }));
      await stageAtRest();
    }
  }
  // The checks above mean something only where sections scroll.
  expect(sectionsThatScroll, "sections that scroll in some window").toBeGreaterThan(0);

  // The one-time sharing ask shows at the top of Settings, over the section.
  await page.viewport(VIEWS[1].width, VIEWS[1].height);
  await stageAtRest();
  const sharing = home["inf:settings:sharing:get"];
  if (!sharing || typeof sharing !== "object") throw new Error("The fresh home read no sharing");
  bridge.push("inf:sharing", { ...sharing, askPending: true });
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-sharing-ask]`))
    .not.toBeNull();
  await open("General");
  expect(await strokeSection("1280 x 800 with the sharing ask, General")).toBe(true);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
