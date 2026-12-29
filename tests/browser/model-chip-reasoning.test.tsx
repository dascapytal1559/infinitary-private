import * as m from "@shared/i18n/messages.generated";
import type { ModelSlotsView } from "@shared/modelSlots";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

// The captain's ask: a model and its reasoning read in one chip, "Claude Opus 5.6 | Auto | ×",
// and the choice there stays a control the keyboard reaches and changes.
test("a model's chip holds its reasoning menu between the name and the ×, by keyboard too", async () => {
  const bridge = fakeBridge(freshHome());
  let slots: ModelSlotsView = {
    usingDefaults: false,
    byName: [],
    models: [
      {
        provider: "anthropic-claude",
        providerLabel: "Claude",
        id: "claude-opus-5-6",
        label: "Claude Opus 5.6",
        slots: ["medium"],
        reasoningCapabilities: { levels: ["low", "medium", "high", "xhigh"] },
      },
    ],
  };
  bridge.answer("inf:models:slots", () => slots);
  const change = "inf:models:reasoning:set";
  bridge.answer(change, () => {
    throw new Error("Disconnected");
  });
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  const head = page.getByRole("button", { name: /^Models/ });
  await expect.element(head).toBeVisible();
  if (head.element().getAttribute("aria-expanded") !== "true") await userEvent.click(head);

  const name = page.getByRole("button", { name: "Claude Opus 5.6", exact: true });
  const menu = page.getByRole("combobox", { name: /Claude Opus 5\.6 reasoning/ });
  const remove = page.getByRole("button", { name: /^Remove Claude Opus 5\.6 from/ });
  await expect.element(menu).toHaveValue("");
  const chip = document.querySelector<HTMLElement>('[data-slot-group="medium"] [data-model-row]');
  const box = (element: Element) => element.getBoundingClientRect();
  expect(chip?.contains(menu.element())).toBe(true);
  expect(box(menu.element()).left).toBeGreaterThanOrEqual(box(name.element()).right);
  expect(box(menu.element()).right).toBeLessThanOrEqual(box(remove.element()).left);

  (name.element() as HTMLElement).focus();
  await userEvent.tab();
  await expect.element(menu).toHaveFocus();
  // The chip clips its contents, so a ring drawn outside the menu would not show.
  expect(getComputedStyle(menu.element()).boxShadow).toContain("inset");
  await userEvent.tab();
  await expect.element(remove).toHaveFocus();

  // A refused save says so beside the chip, which has no room for a sentence.
  await userEvent.tab({ shift: true });
  await userEvent.keyboard("h");
  const refusal = page.getByText(m.settingsReasoningSaveFailed());
  await expect.element(refusal).toBeVisible();
  expect(chip?.contains(refusal.element())).toBe(false);
  await expect.element(menu).toHaveValue("");
  await expect.element(menu).toHaveFocus();

  bridge.answer(change, () => {
    const [model] = slots.models;
    if (!model) throw new Error("The board lost its model");
    slots = { ...slots, models: [{ ...model, reasoning: { medium: { chosen: "high" } } }] };
    return slots;
  });
  await userEvent.tab();
  await userEvent.tab({ shift: true });
  await userEvent.keyboard("h");
  await expect.element(menu).toHaveValue("high");
  await expect.element(menu).toHaveFocus();
  expect(bridge.requests(change)).toEqual([
    ["anthropic-claude/claude-opus-5-6", "medium", "high"],
    ["anthropic-claude/claude-opus-5-6", "medium", "high"],
  ]);
  expect(bridge.unanswered).toEqual([]);
});
