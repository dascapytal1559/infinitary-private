import type { CardThread } from "@shared/cards";
import { IN_BROWSER_ATTRIBUTE, PLATFORM_ATTRIBUTE } from "@shared/platform";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { frames } from "./cardBodyRoom";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, inShown, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * The captain asked for a dot "if there is a new message in the chat", which clears once the
 * thread is read (docs/card-threads.md, "Read on every device"). A phone's browser draws the
 * thread under the card's body, so a card opened there has shown none of a thread that starts
 * below the screen: only scrolling to it reads it.
 */

const CARD_ID = "fm-thread-read";
const BODY = `<p>The long check takes four hours and has to finish before the release goes out, so the
window moves from Wednesday evening to Thursday. Nothing else in the plan changes: the notes are
written, the pictures are in and the help pages went up last week. Releasing today is still open to
you, without the check's result, and a fault it finds later would then need a second release.</p>`;
/** The first iPhone SE, the smallest phone screen. */
const SMALL_PHONE = { width: 320, height: 568 };

function scrollerOf(line: Element): HTMLElement {
  let box = line.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  if (!box) throw new Error("The thread's line has nothing that scrolls it");
  return box;
}

const movingAround = (line: Element) =>
  document
    .getAnimations()
    .filter(
      ({ effect, playState }) =>
        playState === "running" &&
        effect instanceof KeyframeEffect &&
        effect.target?.contains(line) === true,
    );

test("a phone's browser reports a thread below the card's body only once its newest line is scrolled to", async () => {
  document.documentElement.setAttribute(PLATFORM_ATTRIBUTE, "darwin");
  document.documentElement.setAttribute(IN_BROWSER_ATTRIBUTE, "");
  const home = subscribed(
    await seededHome({
      cardId: CARD_ID,
      title: "The release window moves to Thursday",
      body: BODY,
    }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:devices:this-mac", {
    role: "view",
    name: "Mac mini",
    address: "localhost:47624",
    joinedAt: 0,
    contact: "in-reach",
    readOnly: null,
    heardAt: 1,
    caughtUp: 0,
    seenUpdates: true,
    threadReads: true,
  });
  const reads = () => bridge.requests("inf:cards:thread-read");
  const thread = (await bridge.api.cards.thread(CARD_ID)) as CardThread;
  const newest = thread.messages.at(-1)?.id as number;
  Object.defineProperty(document, "hasFocus", { configurable: true, value: () => true });
  try {
    await page.viewport(SMALL_PHONE.width, SMALL_PHONE.height);
    await openWindow(bridge);
    const line = () => inShown(`[data-card-thread-below] [data-thread-message-id="${newest}"]`);
    await expect.poll(() => line().textContent).toContain("Four hours.");
    await stageAtRest();
    // The card's own sighting goes by the same rule and moment, so once it is out the thread's would be too.
    await expect.poll(() => bridge.requests("inf:cards:seen-update").length).toBeGreaterThan(0);
    expect(reads()).toEqual([]);

    const scroller = scrollerOf(line());
    // The card grows a little as it is revealed, which would carry the line past the edge.
    await expect.poll(() => movingAround(line())).toEqual([]);
    // Not clientHeight, whose rounding to a whole pixel leaves a sliver of the line drawn.
    const below = () =>
      line().getBoundingClientRect().top - scroller.getBoundingClientRect().bottom;
    // Whole pixels first, then the fraction of one left over, so the two edges meet exactly.
    scroller.scrollTop += Math.floor(below());
    line().style.translate = `0 ${-below()}px`;
    expect(below()).toBeCloseTo(0, 3);
    await frames(5);
    expect(reads()).toEqual([]);

    line().style.translate = "";
    line().scrollIntoView();
    await expect.poll(reads).toEqual([[CARD_ID, newest]]);
  } finally {
    Reflect.deleteProperty(document, "hasFocus");
    // The language check that follows draws a whole window here, and a card's body past the page's edge never draws.
    await openSize();
  }
});
