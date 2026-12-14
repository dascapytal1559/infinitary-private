import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import textFont from "../../src/renderer/src/design/assets/fonts/spacegrotesk-latin.woff2?url";
import { MAXIMIZE_LABEL, RESTORE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import {
  answerStack,
  bodyDrawn,
  cardBodyFrame,
  cardLeave,
  inCardBody,
  inShown,
  shownEntry,
  stageAtRest,
} from "./stack";
import { openWindow } from "./window";

// INF-75, the captain: "I would want to move the "You asked" section To follow
// the contents positioning and width, but not necessarily its scroll, so it
// should always remain at the top." and, of a card that holds only text, "if
// the content insists on only being that wide, then the card should only be
// that wide".

const ASK =
  "did something change about how we order the cards in the stack? this morning a card I had replied under jumped behind two newer notes, and I want to know whether that is the new reply rule or something else.";
const PARAGRAPH =
  "A card you replied under now keeps its place while its author answers, instead of moving behind newer notes, so the card you are reading stays in front of you.";
const TEXT = { ask: ASK, title: "Yes: it keeps its place", body: `<p>${PARAGRAPH}</p>`.repeat(12) };
const DRAWING = {
  ask: ASK,
  title: "The new order, drawn",
  body: `<p>${PARAGRAPH}</p><figure aria-label="Order"><svg viewBox="0 0 750 90" width="100%"><rect width="750" height="90"/></svg></figure>`,
  risk: true,
};

/**
 * Draws the body in the app's text font, as the app does: this layer serves a
 * frame no font, and a 66-character line is as wide as its font makes it.
 */
async function drawInTextFont(title: string): Promise<void> {
  await bodyDrawn(title);
  const bytes = [...new Uint8Array(await (await fetch(textFont)).arrayBuffer())];
  await inCardBody(
    title,
    async (font: number[]) => {
      const face = new FontFace("Space Grotesk", new Uint8Array(font), { weight: "300 700" });
      document.fonts.add(await face.load());
    },
    bytes,
  );
  await stageAtRest();
}

// A preview (a body with its own style sheet) keeps a Full card's column when
// maximized, so its line starts where that column's text does.
const PREVIEW = {
  ask: ASK,
  title: "The new order, previewed",
  body: `<style>p { margin-block: 8px; }</style><p>${PARAGRAPH}</p>`,
};

/** Where the body's first paragraph starts and ends, across the window. */
async function textEdges(title: string) {
  const at = await inCardBody(title, () => {
    const box = (document.querySelector("p") as Element).getBoundingClientRect();
    return { left: box.left, right: box.right };
  });
  const frame = (cardBodyFrame(title) as HTMLIFrameElement).getBoundingClientRect();
  return { left: frame.left + at.left, right: frame.left + at.right };
}

/**
 * The You asked line starts where the text starts, and its long bubble takes a
 * row of its own from the text's start to its end.
 */
async function expectAskedOnTheText(title: string): Promise<void> {
  await expect
    .poll(async () => {
      const text = await textEdges(title);
      const label = inShown("[data-card-asked-label]").getBoundingClientRect();
      const bubble = inShown("[data-question-bubble]").getBoundingClientRect();
      return [label.left - text.left, bubble.left - text.left, bubble.right - text.right].map(
        (apart) => Math.abs(Math.round(apart)),
      );
    })
    .toEqual([0, 0, 0]);
}

const cardWidth = () =>
  (shownEntry() as HTMLElement).closest("[data-card-envelope]")?.getBoundingClientRect().width ??
  inShown("[data-card-envelope]").getBoundingClientRect().width;

async function press(label: string): Promise<void> {
  const button = page.getByRole("button", { name: label, exact: true }).query() as HTMLElement;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await stageAtRest();
}

test("a text card is as wide as its text, with You asked on the text's edges above its scroll", async () => {
  const home = await seededHome({ notes: [TEXT, DRAWING, PREVIEW] });
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await page.viewport(1600, 900);
  await openWindow(bridge);
  await drawInTextFont(TEXT.title);

  await expect.poll(cardWidth).toBe(657);
  await expectAskedOnTheText(TEXT.title);

  const scroller = inShown("[data-card-body]");
  const line = () => inShown("[data-card-asked-label]").getBoundingClientRect().top;
  const before = line();
  scroller.scrollTop = scroller.scrollHeight;
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(line()).toBe(before);

  await press(MAXIMIZE_LABEL);
  await expectAskedOnTheText(TEXT.title);
  await press(RESTORE_LABEL);
  await userEvent.click(cardLeave());

  // A card with a drawing keeps the wide card, and its line still takes the
  // text's column, beside the risk chart as without it.
  await drawInTextFont(DRAWING.title);
  await expect.poll(cardWidth).toBe(800);
  await press(MAXIMIZE_LABEL);
  await expectAskedOnTheText(DRAWING.title);
  expect(inShown("[data-card-aside]").getBoundingClientRect().width).toBeGreaterThan(0);
  await press(RESTORE_LABEL);
  await userEvent.click(cardLeave());

  await drawInTextFont(PREVIEW.title);
  await press(MAXIMIZE_LABEL);
  await expect
    .poll(async () => {
      const text = await textEdges(PREVIEW.title);
      const label = inShown("[data-card-asked-label]").getBoundingClientRect();
      return Math.abs(Math.round(label.left - text.left));
    })
    .toBe(0);
});
