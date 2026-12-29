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
