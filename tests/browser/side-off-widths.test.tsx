import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { readShellLayout } from "../../src/renderer/src/app/shellLayout";
import { CARD_SIZES } from "../../src/renderer/src/cards/cardGeometry";
import { railStore } from "../../src/renderer/src/plugins/railStore";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { showCard, shownEntry, stageAtRest } from "./stack";
import { openWindow } from "./window";

// INF-210's fix, the captain's ask there: "Something definitely broke in our
// build as it relates to widths when we switched off one of the sides ...
// a lot of patch up work that might have been unnecessary." Kun's design
// pass, row 47, keeps that without the switches: a side with every panel
// hidden gives its room back and changes nothing else. Every card keeps the
// width its size gives it, the message box keeps its own, and a panel the
// person collapsed on the other side reserves no room, as with both sides
// showing panels (docs/renderer.md, "Sides"). The windows are the ones
// INF-210 compared.

const REGULAR = "A short regular note";
const WIDE = "A wide note";
const FULL = "A full width note";
const NOTES = [
  { title: REGULAR, body: "<p>Short.</p>", width: "regular" },
  { title: WIDE, body: "<p>Wider.</p>", width: "wide" },
  { title: FULL, body: "<p>Widest.</p>", width: "full" },
];
const SIZES = [
  { width: 1280, height: 800 },
  { width: 1728, height: 1040 },
  { width: 2560, height: 1080 },
];
/** The stage's margin the card keeps either side of it (THREAD_STAGE_MARGIN, 16 px each). */
const MARGIN = 32;
/** The message box's own width (PROMPT_WIDTH, design skill "The message box"). */
const PROMPT = 560;
/** The panel the left rail holds, collapsed from the start (`DEFAULT_COLLAPSED_PANELS`). */
const LEFT_PANEL = "activity";

/** The panels each rail shows now, as the person sees them there. */
const panelsOn = (side: "left" | "right") =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-rail="${side}"] > [data-side-panel]:not([hidden])`,
    ),
  ].map((panel) => panel.dataset.sidePanel ?? "");

const widthOf = (selector: string) =>
  Math.round(document.querySelector(selector)?.getBoundingClientRect().width ?? 0);
const cardWidth = () => Math.round(shownEntry()?.getBoundingClientRect().width ?? 0);

/** The width each of the three notes, and the message box under it, takes now. */
async function widths() {
  const read: Record<string, { card: number; prompt: number }> = {};
  for (const title of [REGULAR, WIDE, FULL]) {
    await showCard(title);
    await stageAtRest();
    read[title] = { card: cardWidth(), prompt: widthOf("[data-prompt-dock]") };
  }
  await showCard(REGULAR);
  await stageAtRest();
  return read;
}

test("a side with every panel hidden leaves every card's width and the message box as they are, and the panel on the other side takes only its own room", async () => {
  const bridge = fakeBridge(await seededHome({ notes: NOTES }));
  await page.viewport(SIZES[0]?.width ?? 0, SIZES[0]?.height ?? 0);
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: REGULAR, exact: true })).toBeVisible();
  // Tasks draws nothing in a page (its frame's code is empty here), so the
  // right rail shows nothing from the start and Activity is the left's only panel.
  expect(panelsOn("left")).toEqual([LEFT_PANEL]);
  expect(panelsOn("right")).toEqual([]);

  for (const size of SIZES) {
    await page.viewport(size.width, size.height);
    railStore.show(LEFT_PANEL);
    await stageAtRest();
    const at = `${size.width} px`;
    const shown = await widths();
    // The sizes themselves, as far as the window keeps its 32 px margins.
    expect(shown[REGULAR]?.card, at).toBe(CARD_SIZES.regular);
    expect(shown[WIDE]?.card, at).toBe(Math.min(CARD_SIZES.wide, size.width - MARGIN));
    expect(shown[FULL]?.card, at).toBe(Math.min(CARD_SIZES.full, size.width - MARGIN));
    expect(shown[REGULAR]?.prompt, at).toBe(PROMPT);

    // The left's one panel hidden too: neither side shows anything, and the
    // collapsed panel asked for no room before either.
    railStore.hide(LEFT_PANEL);
    await stageAtRest();
    expect(panelsOn("left"), at).toEqual([]);
    expect(readShellLayout().railsWidth, at).toBe(0);
    expect(await widths(), at).toEqual(shown);
  }

  // An expanded panel on the left, with the right showing nothing, takes its room and no more.
  await page.viewport(1728, 1040);
  railStore.show(LEFT_PANEL);
  railStore.expand(LEFT_PANEL);
  await stageAtRest();
  const { left, right, railsWidth } = readShellLayout();
  const rail = Math.round(
    document.querySelector('[data-rail="left"]')?.getBoundingClientRect().width ?? 0,
  );
  // The right side shows nothing, so only the left rail's ask is the stage's loss.
  expect(right).toBe(0);
  expect(Math.round(left)).toBe(rail);
  expect(railsWidth).toBe(left);
  const read = await widths();
  expect(read[WIDE]?.card).toBe(CARD_SIZES.wide);
  expect(read[WIDE]?.prompt).toBe(PROMPT);
  // The card sits in the middle of the room the rail leaves, not of the window.
  await showCard(WIDE);
  await stageAtRest();
  const box = shownEntry()?.getBoundingClientRect();
  expect((box?.left ?? 0) + (box?.width ?? 0) / 2).toBeCloseTo((left + 1728) / 2, 0);
}, 90_000);
