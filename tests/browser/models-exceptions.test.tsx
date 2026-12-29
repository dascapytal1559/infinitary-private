import * as m from "@shared/i18n/messages.generated";
import type { KnowledgeDirectionRow } from "@shared/knowledge";
import type { ModelSlotsView } from "@shared/modelSlots";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The person's ask: exceptions in the Intelligence setting, such as
 * performance work going to one model, kept to "some simple UI", with
 * anything more involved asked of the first mate (docs/knowledge.md,
 * "Exceptions").
 *
 * Layer: the window in a page, its board and rules answered as the core
 * answers them, recording the changes the lane sends.
 */

const SLOTS: ModelSlotsView = {
  usingDefaults: false,
  byName: [],
  models: [
    {
      provider: "openai-codex",
      providerLabel: "Codex",
      id: "gpt-6.1-terra",
      label: "GPT-6.1 Terra",
      slots: ["medium"],
    },
    {
      provider: "google-antigravity",
      providerLabel: "Antigravity",
      id: "gemini-4-neon",
      label: "Gemini 4 Neon",
      slots: [],
    },
  ],
};

const rule = (over: Partial<KnowledgeDirectionRow>): KnowledgeDirectionRow => ({
  id: "performance",
  kind: "direction",
  title: "Performance work",
  text: "Making something faster or use less memory.",
  scope: "captain",
  scopeName: "First mate only",
  origin: "captain-turn",
  authority: "instruction",
  revision: 2,
  updatedAt: Date.parse("2026-12-01T10:00:00Z"),
  ...over,
});

const RULES = [
  rule({ model: "google-antigravity/gemini-4-neon" }),
  rule({ id: "old-work", title: "Old work", model: "google-antigravity/gemini-2" }),
  rule({ id: "plain-words", title: "Plain words", text: "Write every card in plain words." }),
];

async function openLane() {
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:models:slots", SLOTS);
  bridge.answer("inf:settings:routing:get", { dynamicRouting: true, pins: [] });
  bridge.answer("inf:knowledge:enabled", { enabled: true, held: false });
  bridge.answer("inf:knowledge:directions", {
    state: "ready",
    scope: "all",
    rows: RULES,
    total: RULES.length,
    page: 0,
  });
  bridge.answer("inf:knowledge:collections", { state: "ready", collections: [] });
  bridge.answer("inf:knowledge:direction:set", (change) => ({
    op: (change as { op: "add" }).op,
    direction: rule({}),
  }));
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  const head = page.getByRole("button", { name: /^Models/ });
  await expect.element(head).toBeVisible();
  if (head.element().getAttribute("aria-expanded") !== "true") await userEvent.click(head);
  const lane = () => document.querySelector<HTMLElement>('[data-slot-group="exceptions"]');
  await expect.poll(() => lane()?.querySelectorAll("[data-exception]").length).toBe(2);
  return { bridge, head, lane: lane as () => HTMLElement };
}

const sent = (bridge: ReturnType<typeof fakeBridge>) =>
  bridge.requests("inf:knowledge:direction:set").map((args: unknown[]) => args[0]);

test("the lane lists the rules that name a model and changes one's model from its menu", async () => {
  const { bridge, head, lane } = await openLane();

  const groups = [...document.querySelectorAll("[data-models-board] [data-slot-group]")].map(
    (each) => each.getAttribute("data-slot-group"),
  );
  expect(groups.slice(-3)).toEqual(["low", "exceptions", "off"]);
  // A dragged model finds no level to drop on here.
  expect(lane().hasAttribute("data-drop-level")).toBe(false);
  const row = lane().querySelector('[data-exception="performance"]');
  expect(row?.textContent).toContain("Performance work");
  // The person's ask: a model in no level puts no note on its rule's row.
  expect(row?.querySelector(".fm-exc-note")).toBeNull();
  expect(lane().querySelector('[data-exception="old-work"]')?.textContent).toContain(
    m.settingsExceptionsNotServed(),
  );
  expect(lane().textContent).not.toContain("Plain words");
  expect(head.element().textContent).toContain(m.settingsModelsSummaryExceptions({ count: "2" }));
  // Adding, wording and removing a rule are the first mate's.
  expect(lane().querySelector("button")).toBeNull();

  // A new quota reading that leaves the model spent says so on its row.
  bridge.answer("inf:models:slots", {
    ...SLOTS,
    models: SLOTS.models.map((model) => ({ ...model, spent: {} })),
  });
  bridge.push("inf:quota", { generatedAt: new Date(0).toISOString(), fetchedAt: 0, providers: [] });
  await expect.poll(() => row?.textContent).toContain(m.settingsExceptionsSpentUnknown());

  const menu = page.getByRole("combobox", {
    name: m.settingsExceptionsModelFor({ name: "Performance work" }),
  });
  await expect.element(menu).toHaveValue("google-antigravity/gemini-4-neon");
  await userEvent.selectOptions(menu, "openai-codex/gpt-6.1-terra");
  await expect
    .poll(() => sent(bridge))
    .toEqual([
      {
        op: "revise",
        id: "performance",
        text: "Making something faster or use less memory.",
        scope: "captain",
        model: "openai-codex/gpt-6.1-terra",
        expectedRevision: 2,
        reason: m.settingsKnowledgeNoteDefault(),
      },
    ]);
});
