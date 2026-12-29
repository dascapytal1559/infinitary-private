import { buildFrameDocument } from "@shared/plugins/frameDocument";
import { expect, test } from "vitest";
import { CARD_SIZES } from "../../src/renderer/src/cards/cardGeometry";
import { cardBodyMarkup, cardStylesheet } from "../../src/renderer/src/cards/prototypeSrcdoc";
import { openSize } from "./window";

/**
 * Intent: the captain's words on a card whose wording figure carried a
 * caption, "expect current and proposed side by side?". The caption stands
 * across the figure and the two wordings side by side under it, on a wide
 * card and at the full width a maximized card's body takes, whose room would
 * hold a third column. A card too narrow for both keeps them stacked
 * (docs/card-authoring.md, "Old and new wording").
 *
 * And their "its always pretty confusing which caption belongs to what
 * segment. sometimes caption is above, sometimes its below": the caption
 * stands close over its own wordings and clear of the comparison before it,
 * a caption written last included.
 */

const CAPTION = `<figcaption>Step 5 of the sync instructions (<span class="inf-mono">docs/upstream-sync.md</span>)</figcaption>`;
/** The figure from the card the captain pictured. */
const wordings = (first: string, last: string) => `
  <figure data-inf-wording>
    ${first}
    <blockquote data-inf-before>If any item needs a captain decision, pause before committing and put all such items on one decision card, showing both sides, what each keeps and loses, and your recommended pick.</blockquote>
    <blockquote data-inf-after>If any item needs a captain decision, put all such items on one decision card, showing both sides, what each keeps and loses, and your recommended pick. When the sync can keep both sides, keep both and put that card up after the sync has merged; otherwise pause before committing.</blockquote>
    ${last}
  </figure>`;
const BODY = wordings(CAPTION, "");

/** The last figure's parts as a card this wide draws them, in a page of the card's own. */
async function drawn(width: number, body = BODY) {
  const frame = document.createElement("iframe");
  frame.style.cssText = `width:${width}px;height:600px;border:0`;
  frame.srcdoc = buildFrameDocument({
    csp: "",
    theme: "dark",
    style: cardStylesheet(),
    html: cardBodyMarkup(body).html,
  });
  const loaded = new Promise((done) => frame.addEventListener("load", done, { once: true }));
  document.body.replaceChildren(frame);
  await loaded;
  const box = (part: string) => {
    const found = [
      ...(frame.contentDocument?.querySelectorAll(`[data-inf-wording]${part}`) ?? []),
    ].at(-1);
    if (!found) throw new Error(`The card drew no figure part ${part}`);
    return found.getBoundingClientRect();
  };
  return {
    /** Where the first figure's wordings end. */
    bottom: Math.max(
      ...[
        ...(frame.contentDocument
          ?.querySelector("[data-inf-wording]")
          ?.querySelectorAll("[data-inf-wording-side]") ?? []),
      ].map((side) => side.getBoundingClientRect().bottom),
    ),
    figure: box(""),
    caption: box(" > figcaption"),
    current: box(' > [data-inf-wording-side="before"]'),
    proposed: box(' > [data-inf-wording-side="after"]'),
  };
}

test("a captioned wording figure sets both wordings side by side under its caption", async () => {
  await openSize();
  for (const card of ["wide", "full"] as const) {
    const { figure, caption, current, proposed } = await drawn(CARD_SIZES[card]);
    expect(current.top, `${card}: under the caption`).toBeGreaterThanOrEqual(caption.bottom);
    expect(proposed.top, `${card}: on one row`).toBe(current.top);
    expect(proposed.left, `${card}: beside each other`).toBeGreaterThan(current.right);
    expect(proposed.width, `${card}: equal columns`).toBeCloseTo(current.width, 1);
    expect(current.left, `${card}: from the figure's start`).toBeCloseTo(figure.left, 1);
    expect(proposed.right, `${card}: to the figure's end`).toBeCloseTo(figure.right, 1);
  }

  const { caption, current, proposed } = await drawn(CARD_SIZES.regular);
  expect(current.top).toBeGreaterThanOrEqual(caption.bottom);
  expect(proposed.top).toBeGreaterThanOrEqual(current.bottom);
  expect(proposed.width).toBeCloseTo(current.width, 1);
});

test("a wording figure's caption stands 4 px over its wordings and 24 px under the comparison before it", async () => {
  await openSize();
  for (const width of [350, CARD_SIZES.regular, CARD_SIZES.wide]) {
    for (const [first, last] of [
      [CAPTION, ""],
      ["", CAPTION],
    ] as const) {
      const captioned = wordings(first, last);
      for (const earlier of [captioned, wordings("", "")]) {
        const { bottom, caption, current } = await drawn(width, earlier + captioned);
        const where = `${width} px, caption written ${first ? "first" : "last"}`;
        expect(Math.round(current.top - caption.bottom), where).toBe(4);
        expect(Math.round(caption.top - bottom), where).toBe(24);
      }
    }
  }
});
