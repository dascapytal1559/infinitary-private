import type { CardMessage } from "@shared/cards";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { MessageList } from "../../src/renderer/src/cards/CardThread";
import { ResponseCard } from "../../src/renderer/src/design/cards/ResponseCard";
import "../../src/renderer/src/design/styles.css";
import "../../src/renderer/src/phone/phone.css";

/**
 * The captain, on the line a card's revision leaves in its thread: "I want these types of
 * messages kept to one collapsed line that I can expand for more detail if I need." The line
 * is the one in their picture, which filled nine lines: two long names and three parts removed.
 */
const LAG = "How often direct lags the 64.98 ms baseline, and when the accelerator wins";
const ADD = "Adding a second direct connection vs adding an accelerator";
const revised: CardMessage = {
  id: 2,
  cardId: "c",
  who: "host",
  text: `Changed “${LAG}” and “${ADD}”`,
  said: { m: "cardRevisionLineChanged", a: { parts: "" } },
  revision: {
    lifecycleId: "l1",
    offerId: "o2",
    previousOfferId: "o1",
    released: true,
    targets: [
      { id: 0, label: LAG, region: "body" },
      { id: 1, label: ADD, region: "body" },
    ],
    removed: 3,
  },
  at: 1,
};

let host: HTMLElement | undefined;
afterEach(() => host?.remove());

// The thread column at its narrowest, at the picture's width, and as wide as a full window's.
test.each([240, 340, 700])(
  "a revision's line is one line at %ipx until it is opened",
  async (width) => {
    host = document.createElement("div");
    host.style.width = `${width}px`;
    document.body.append(host);
    createRoot(host).render(<MessageList messages={[revised]} />);
    const fold = () => host?.querySelector<HTMLElement>("[data-revision-more]");
    const line = () => host?.querySelector<HTMLElement>(".revision-line") as HTMLElement;
    const links = () =>
      [...(host?.querySelectorAll("[data-revision-link]") ?? [])].map((link) => link.textContent);
    await expect.poll(() => fold()?.getAttribute("aria-expanded")).toBe("false");
    const oneLine = Number.parseFloat(getComputedStyle(line()).lineHeight);
    expect(line().getBoundingClientRect().height).toBeLessThan(oneLine * 1.5);
    expect(line().scrollWidth).toBeLessThanOrEqual(line().clientWidth);
    expect(links()).toEqual([]);

    await userEvent.click(fold() as HTMLElement);
    await expect.poll(links).toEqual([`“${LAG}”`, `“${ADD}”`]);
    expect(line().innerText).toContain("3 parts removed");
    expect(line().scrollWidth).toBeLessThanOrEqual(line().clientWidth);

    await userEvent.click(fold() as HTMLElement);
    await expect.poll(links).toEqual([]);
    expect(line().getBoundingClientRect().height).toBeLessThan(oneLine * 1.5);
  },
);

/** A line of the thread the captain or the first mate wrote, too short to wrap. */
const said = (id: number, who: "captain" | "firstmate"): CardMessage => ({
  id,
  cardId: "c",
  who,
  text: `Line ${id}`,
  at: id,
});
const frames = async (count: number) => {
  for (let at = 0; at < count; at++) await new Promise(requestAnimationFrame);
};

/** A thread at its foot in a room too short for what `folded` opens, with a line below it. */
async function atFootOver(folded: CardMessage): Promise<HTMLElement> {
  host = document.createElement("div");
  host.style.cssText = "width:240px;height:110px;display:flex;flex-direction:column";
  document.body.append(host);
  const lines = [1, 2, 3, 4, 5].map((id) => said(id, id % 2 ? "captain" : "firstmate"));
  createRoot(host).render(
    <MessageList messages={[...lines, { ...folded, id: 6 }, said(7, "firstmate")]} />,
  );
  await expect.poll(() => host?.querySelector("[data-thread-messages]")).not.toBeNull();
  const list = host.querySelector("[data-thread-messages]") as HTMLElement;
  await expect.poll(() => list.scrollTop).toBeGreaterThan(0);
  await expect
    .poll(() => list.scrollHeight - list.clientHeight - list.scrollTop)
    .toBeLessThanOrEqual(1);
  return list;
}

const settings = {
  ...said(6, "captain"),
  answers: Array.from({ length: 12 }, (_, at) => ({ name: `setting-${at}`, values: ["on"] })),
} as CardMessage;
/** Each fold in a thread: its name, its button, what it opens and the message it is in. */
const folds: [string, string, string, CardMessage][] = [
  ["a revision's line", "[data-revision-more]", ".revision-line", revised],
  ["a message's settings", "[data-thread-settings-toggle]", "[data-thread-settings]", settings],
];

// The review of the fold: at the foot of a short thread, opening one sent its first names above the view.
test.each(folds)(
  "opening %s at the foot keeps its first line in view",
  async (_name, button, _opens, folded) => {
    const list = await atFootOver(folded);
    const fold = list.querySelector<HTMLElement>(button) as HTMLElement;
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(fold);
    await expect.poll(() => fold.getAttribute("aria-expanded")).toBe("true");
    await frames(6);
    expect(list.scrollHeight - list.clientHeight - list.scrollTop).toBeGreaterThan(24);
    const top = () => fold.getBoundingClientRect().top - list.getBoundingClientRect().top;
    expect(top()).toBeGreaterThanOrEqual(0);
    expect(top()).toBeLessThan(list.clientHeight / 2);
  },
);

/** Where what a reader sees at `element` starts and ends: every scrolling box around it cuts it. */
function sightAt(element: Element): { top: number; bottom: number } {
  const sight = { top: 0, bottom: window.innerHeight };
  for (let at = element.parentElement; at && at !== document.body; at = at.parentElement) {
    if (getComputedStyle(at).overflowY === "visible") continue;
    const box = at.getBoundingClientRect();
    sight.top = Math.max(sight.top, box.top);
    sight.bottom = Math.min(sight.bottom, box.bottom);
  }
  return sight;
}

// The review of the rebase: in a phone's browser the thread stands under the card's words at its
// full height and the card scrolls, so what a line at the foot opened stayed out of sight.
test.each(
  folds.flatMap(([name, button, opens, folded]) =>
    [
      { place: "in a tall card", card: 640, screen: 640 },
      { place: "in a card shorter than what it opens", card: 170, screen: 170 },
      { place: "in a card the screen cuts off", card: 640, screen: 300 },
    ].map((size) => ({ name, button, opens, folded, ...size })),
  ),
)("under the card's words, opening $name $place shows as much as fits", async (story) => {
  host = document.createElement("div");
  host.className = "phone-shell";
  host.style.cssText = `width:361px;--phone-height:${story.screen}px;overflow-y:auto`;
  document.body.append(host);
  createRoot(host).render(
    <ResponseCard width="100%" minHeight={0} style={{ height: story.card }}>
      <div style={{ height: 900 }} />
      <div data-card-thread-below="">
        <MessageList messages={[said(5, "captain"), { ...story.folded, id: 6 }]} />
      </div>
    </ResponseCard>,
  );
  await expect.poll(() => host?.querySelector(story.button)).not.toBeNull();
  const fold = host.querySelector<HTMLElement>(story.button) as HTMLElement;
  const body = host.querySelector("[data-card-body]") as HTMLElement;
  // The reader has the folded line at the foot of what they see.
  body.scrollTop = body.scrollHeight;
  host.scrollTop += fold.getBoundingClientRect().bottom + 12 - host.getBoundingClientRect().bottom;
  await frames(2);
  await userEvent.click(fold);
  await expect.poll(() => fold.getAttribute("aria-expanded")).toBe("true");
  await frames(6);
  const sight = sightAt(fold);
  const above = fold.getBoundingClientRect().top - sight.top;
  const opened = host.querySelector(story.opens) as HTMLElement;
  const unseen = opened.getBoundingClientRect().bottom - sight.bottom;
  expect(above, "the fold's own line stays in sight").toBeGreaterThanOrEqual(0);
  // Either all of it shows, or its own line stands at the top, under the rule's 8px of air.
  expect(unseen <= 1 || above <= 9, `${unseen}px unseen with ${above}px above`).toBe(true);
});
