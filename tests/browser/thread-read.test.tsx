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
function answer(bridge: FakeBridge, thread: CardThread, text: string): CardThread {
  const last = thread.messages.at(-1);
  if (!last) throw new Error("The seeded thread is empty");
  const next = { ...thread, messages: [...thread.messages, { ...last, id: last.id + 1, text }] };
  bridge.push("inf:cards:thread", next);
  return next;
}

async function openThread(prepare: (bridge: FakeBridge) => void = () => {}) {
  const home = subscribed(await seededHome({ cardId: CARD_ID, title: TITLE }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  prepare(bridge);
  const thread = (await bridge.api.cards.thread(CARD_ID)) as CardThread;
  await openSize();
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await expect.poll(lines).toBe(2);
  await stageAtRest();
  return { bridge, thread };
}

test("an open thread in front reports its newest line once for each, and nothing from behind another window", async () => {
  present(false);
  try {
    const { bridge, thread } = await openThread();
    const reads = () => bridge.requests("inf:cards:thread-read");
    expect(reads()).toEqual([]);

    present(true);
    const newest = thread.messages.at(-1)?.id as number;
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

test("a window on a first mate from before the read mark asks it nothing it cannot read", async () => {
  const older: ThisMac = {
    role: "view",
    name: "Mac mini",
    address: "192.168.1.20",
    joinedAt: Date.now() - 3_600_000,
    contact: "in-reach",
    readOnly: null,
    heardAt: Date.now(),
    caughtUp: 0,
    seenUpdates: true,
  };
  present(true);
  try {
    const { bridge } = await openThread((each) => each.answer("inf:devices:this-mac", older));
    // The card's own sighting goes by the same rule and moment, so once it is out the thread's would be too.
    await expect.poll(() => bridge.requests("inf:cards:seen-update").length).toBeGreaterThan(0);
    expect(bridge.requests("inf:cards:thread-read")).toEqual([]);
  } finally {
    Reflect.deleteProperty(document, "hasFocus");
  }
});
