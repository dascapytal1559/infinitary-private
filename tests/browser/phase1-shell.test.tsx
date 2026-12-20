import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox } from "./prompt";
import { stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

const screenLabel = () =>
  document.querySelector("[data-screen-label]")?.getAttribute("data-screen-label");

test("settings opens as its own state, and the keyboard leaves it", async () => {
  // The ungated home: a subscription that answers.
  const bridge = fakeBridge(subscribed(freshHome()));
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => document.body.dataset.theme).toBe("dark");
  await expect.poll(() => messageBox()?.disabled).toBe(false);

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await expect.poll(screenLabel).toBe("Settings");
  // Settings is a card on the stage (INF-330's plan): once it has arrived, Esc hides it, as it hides any held card.
  await stageAtRest();
  await userEvent.keyboard("{Escape}");
  await expect.poll(screenLabel).toBe("Null state");
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
