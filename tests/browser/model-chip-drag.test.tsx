import type { ModelSlotsView } from "@shared/modelSlots";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

const ASTRA = "openai-codex/gpt-6.3-astra";

/** What a chip shows, part by part: its name, its reasoning and its ×. */
const shown = (chip: Element | null | undefined) => [
  chip?.querySelector(".fm-models-chip-label")?.textContent,
  chip?.querySelector("select")?.selectedOptions[0]?.textContent,
  chip?.querySelector(".fm-models-chip-x")?.textContent,
];

// The captain's report: dragging and dropping a model's chip did not draw its reasoning in it.
test("a model's chip keeps its reasoning while it is dragged and once it is dropped", async () => {
  const levels = ["low", "medium", "high", "xhigh"] as const;
  let slots: ModelSlotsView = {
    usingDefaults: false,
    byName: [],
    models: [
      {
        provider: "openai-codex",
        providerLabel: "Codex",
        id: "gpt-6.3-astra",
        label: "GPT-6.3 Astra",
        slots: ["high"],
        reasoning: { high: { chosen: "high" } },
        reasoningCapabilities: { levels: [...levels] },
      },
    ],
  };
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:models:slots", () => slots);
  bridge.answer("inf:models:slots:set", (key, slot, on) => {
    slots = {
      ...slots,
      models: slots.models.map((model) =>
        `${model.provider}/${model.id}` === key
          ? { ...model, slots: on ? [...model.slots, slot] : model.slots.filter((s) => s !== slot) }
          : model,
      ),
    };
    return slots;
  });
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  const head = page.getByRole("button", { name: /^Models/ });
  await expect.element(head).toBeVisible();
  if (head.element().getAttribute("aria-expanded") !== "true") await userEvent.click(head);

  const name = page.getByRole("button", { name: "GPT-6.3 Astra", exact: true });
  await expect.element(name).toBeVisible();
  name.element().scrollIntoView({ block: "center" });
  const chipIn = (level: string) =>
    document.querySelector(`[data-slot-group="${level}"] [data-model-row="${ASTRA}"]`);
  const resting = chipIn("high")?.getBoundingClientRect();
  const grabbed = name.element().getBoundingClientRect();
  const lane = document.querySelector('[data-slot-group="medium"]')?.getBoundingClientRect();
  if (!resting || !lane) throw new Error("The chip or the level it is dragged to has no box");
  const at = (x: number, y: number) => ({
    clientX: x,
    clientY: y,
    bubbles: true,
    button: 0,
    pointerId: 1,
    isPrimary: true,
  });
  const start = { x: grabbed.x + grabbed.width / 2, y: grabbed.y + grabbed.height / 2 };
  const over = { x: lane.x + lane.width / 2, y: lane.bottom - 12 };
  name.element().dispatchEvent(new PointerEvent("pointerdown", at(start.x, start.y)));
  window.dispatchEvent(new PointerEvent("pointermove", at(over.x, over.y)));
  const dragged = () => document.querySelector(".fm-models-ghost");
  await expect.poll(dragged).not.toBeNull();
  expect(shown(dragged())).toEqual(["GPT-6.3 Astra", "High", "×"]);
  const box = dragged()?.getBoundingClientRect();
  expect(box?.width).toBeCloseTo(resting.width, 0);
  expect(box?.height).toBeCloseTo(resting.height, 0);

  // The new level has no choice of its own, so the dropped chip follows it.
  window.dispatchEvent(new PointerEvent("pointerup", at(over.x, over.y)));
  await expect.poll(() => shown(chipIn("medium"))).toEqual(["GPT-6.3 Astra", "Auto", "×"]);
  expect(dragged()).toBeNull();
  expect(chipIn("high")).toBeNull();
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
