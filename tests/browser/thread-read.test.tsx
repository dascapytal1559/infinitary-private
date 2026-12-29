import type { CardThread } from "@shared/cards";
import type { ThisMac } from "@shared/devices";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { type FakeBridge, fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, inShown, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * The captain, of the phone card's thread icon: its dot clears "on every
 * device" once a thread is read on one (docs/card-threads.md, "Read on every
 * device"). So a thread open in the window in front tells its first mate the
 * newest line it showed, once for each new line, and a window behind another
 * tells it nothing. A first mate from before the mark is never asked.
 */

const CARD_ID = "fm-thread-read";
const TITLE = "The release window moves to Thursday";

/** The window is in front of the captain, or behind another one. */
const present = (value: boolean) => {
  Object.defineProperty(document, "hasFocus", { configurable: true, value: () => value });
  window.dispatchEvent(new Event(value ? "focus" : "blur"));
};

const lines = () => inShown("[data-card-thread]").querySelectorAll("[data-thread-message]").length;

/** The first mate adds a line to the open thread. */
function answer(bridge: FakeBridge, thread: CardThread, text: string): void {
  const last = thread.messages.at(-1);
  if (!last) throw new Error("The seeded thread is empty");
  bridge.push("inf:cards:thread", {
    ...thread,
    messages: [...thread.messages, { ...last, id: last.id + 1, text }],
  });
}

test("an open thread in front reports its newest line once for each, and nothing from behind another window or to an older first mate", async () => {
  const updated: ThisMac = {
    role: "view",
    name: "Mac mini",
    address: "192.168.1.20",
    joinedAt: Date.now() - 3_600_000,
    contact: "in-reach",
    readOnly: null,
    heardAt: Date.now(),
    caughtUp: 0,
    seenUpdates: true,
    threadReads: true,
  };
  const { threadReads: _, ...older } = updated;
  const home = subscribed(await seededHome({ cardId: CARD_ID, title: TITLE }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:devices:this-mac", updated);
  const reads = () => bridge.requests("inf:cards:thread-read");
  const thread = (await bridge.api.cards.thread(CARD_ID)) as CardThread;
  const newest = thread.messages.at(-1)?.id as number;

  present(false);
  try {
    await openSize();
    await openWindow(bridge);
    await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
    await expect.poll(lines).toBe(2);
    await stageAtRest();
    expect(reads()).toEqual([]);

    bridge.push("inf:devices:this-mac", older);
    present(true);
    // The card's own sighting goes by the same rule and moment, so once it is out the thread's would be too.
    await expect.poll(() => bridge.requests("inf:cards:seen-update").length).toBeGreaterThan(0);
    expect(reads()).toEqual([]);

    bridge.push("inf:devices:this-mac", updated);
    await expect.poll(reads).toEqual([[CARD_ID, newest]]);

    answer(bridge, thread, "It starts at noon.");
    await expect.poll(lines).toBe(3);
    await expect.poll(reads).toEqual([
      [CARD_ID, newest],
      [CARD_ID, newest + 1],
    ]);
  } finally {
    Reflect.deleteProperty(document, "hasFocus");
  }
});
