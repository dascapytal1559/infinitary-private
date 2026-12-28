import * as m from "@shared/i18n/messages.generated";
import type { ModelSlotsView } from "@shared/modelSlots";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

// The approved Intelligence setting must keep the last saved default and keyboard focus on refusal.
test("a keyboard change to Normal retries after refusal and resets only that level", async () => {
  const bridge = fakeBridge(freshHome());
  let slots: ModelSlotsView = {
    usingDefaults: false,
    byName: [],
    models: [
      {
        provider: "openai-codex",
        providerLabel: "Codex",
        id: "gpt-6.3-astra",
        label: "GPT-6.3 Astra",
        slots: ["medium"],
        reasoningCapabilities: { levels: ["low", "medium", "high", "xhigh"] },
      },
    ],
    levelReasoning: { premium: "xhigh", high: "xhigh", medium: "medium", low: "medium" },
  };
  bridge.answer("inf:models:slots", () => slots);
  const change = "inf:models:level-reasoning:set";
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
  const menu = page.getByRole("combobox", {
    name: `${m.uiSlotMedium()}: ${m.settingsLevelsReasoning()}`,
    exact: true,
  });
  await expect.element(menu).toHaveValue("medium");
  (menu.element() as HTMLElement).focus();
  await userEvent.keyboard("l");
  await expect.element(page.getByText(m.settingsReasoningSaveFailed())).toBeVisible();
  await expect.element(menu).toHaveValue("medium");
  await expect.element(menu).toHaveFocus();
  bridge.answer(change, (_, level) => {
    slots = { ...slots, levelReasoning: { ...slots.levelReasoning!, medium: level ?? "medium" } };
    return slots;
  });
  await userEvent.tab();
  await userEvent.tab({ shift: true });
  await userEvent.keyboard("h");
  await expect.element(menu).toHaveValue("high");
  await expect.element(menu).toHaveFocus();
  await expect.element(page.getByText(m.settingsReasoningSaveFailed())).not.toBeInTheDocument();
  await userEvent.selectOptions(menu, "");
  await expect.element(menu).toHaveValue("medium");
  expect(bridge.requests(change)).toEqual([
    ["medium", "low"],
    ["medium", "high"],
    ["medium", null],
  ]);
  expect(bridge.requests("inf:models:reasoning:set")).toEqual([]);
  expect(bridge.unanswered).toEqual([]);
});
