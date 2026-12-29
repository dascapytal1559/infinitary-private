import type { CardMessage } from "@shared/cards";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { MessageList } from "../../src/renderer/src/cards/CardThread";
import "../../src/renderer/src/design/styles.css";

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

// The review of the fold: at the foot of a short thread, opening one sent its first names above the view.
test.each([
  ["a revision's line", "[data-revision-more]", revised],
  [
    "a message's settings",
    "[data-thread-settings-toggle]",
    {
      ...said(6, "captain"),
      answers: Array.from({ length: 12 }, (_, at) => ({ name: `setting-${at}`, values: ["on"] })),
    } as CardMessage,
  ],
])("opening %s at the foot keeps its first line in view", async (_name, button, folded) => {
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
});
