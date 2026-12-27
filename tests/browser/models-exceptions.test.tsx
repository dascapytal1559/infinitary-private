import * as m from "@shared/i18n/messages.generated";
import type { KnowledgeDirectionRow } from "@shared/knowledge";
import type { ModelSlotsView } from "@shared/modelSlots";
import type { RunbookView } from "@shared/runbooks";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The person's ask: exceptions in the Intelligence setting, such as
 * performance work going to one model, "and any future rule that I might
 * add", with one general line that a persona runs on its own file's model
 * (docs/knowledge.md, "Exceptions"; docs/keyboard.md, "Lists and Settings").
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
  rule({ id: "plain-words", title: "Plain words", text: "Write every card in plain words." }),
];

const persona = (enabled: boolean): RunbookView => ({
  id: "persona",
  name: "Persona",
  description: "Take a named person's view.",
  source: "personal",
  enabled,
});

async function openLane(books: () => RunbookView[]) {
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
  bridge.answer("inf:settings:runbooks:get", books);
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
  await expect.poll(() => lane()?.querySelectorAll("[data-exception]").length).toBe(1);
  return { bridge, head, lane: lane as () => HTMLElement };
}

const sent = (bridge: ReturnType<typeof fakeBridge>) =>
  bridge.requests("inf:knowledge:direction:set").map((args: unknown[]) => args[0]);

test("the lane lists the rules that name a model, and adds, edits and removes them from the keyboard", async () => {
  let books = [persona(true)];
  const { bridge, head, lane } = await openLane(() => books);

  const groups = [...document.querySelectorAll("[data-models-board] [data-slot-group]")].map(
    (each) => each.getAttribute("data-slot-group"),
  );
  expect(groups.slice(-3)).toEqual(["low", "exceptions", "off"]);
  // A dragged model finds no level to drop on here.
  expect(lane().hasAttribute("data-drop-level")).toBe(false);
  const row = lane().querySelector('[data-exception="performance"]');
  expect(row?.textContent).toContain("Performance work");
  expect(row?.textContent).toContain(m.settingsExceptionsEveryProject());
  expect(row?.textContent).toContain("Gemini 4 Neon");
  expect(row?.textContent).toContain(m.settingsExceptionsNoLevel());
  expect(lane().textContent).not.toContain("Plain words");
  expect(head.element().textContent).toContain(m.settingsModelsSummaryExceptions({ count: "1" }));

  // The persona line stands only while the persona runbook is on.
  const line = () => lane().querySelector("[data-exception-persona]")?.textContent ?? null;
  await expect.poll(line).toBe(m.settingsExceptionsPersona());
  books = [persona(false)];
  bridge.push("inf:event", { type: "runbooks_changed" });
  await expect.poll(line).toBeNull();

  // A new quota reading that leaves the model spent says so on its row.
  bridge.answer("inf:models:slots", {
    ...SLOTS,
    models: SLOTS.models.map((model) => ({ ...model, spent: {} })),
  });
  bridge.push("inf:quota", { generatedAt: new Date(0).toISOString(), fetchedAt: 0, providers: [] });
  await expect.poll(() => row?.textContent).toContain(m.settingsExceptionsSpentUnknown());

  // Add, from the keyboard, naming what is missing before anything is sent.
  const add = page.getByRole("button", { name: m.settingsExceptionsAdd() });
  (add.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const kind = page.getByRole("textbox", { name: m.settingsExceptionsKind() });
  await expect.element(kind).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("alert")).toHaveTextContent(m.settingsExceptionsNeedName());
  await userEvent.keyboard("Reviews{Enter}");
  await expect.element(page.getByRole("alert")).toHaveTextContent(m.settingsExceptionsNeedModel());
  expect(sent(bridge)).toEqual([]);
  await userEvent.selectOptions(
    page.getByRole("combobox", { name: m.settingsExceptionsModel() }),
    "openai-codex/gpt-6.1-terra",
  );
  await userEvent.click(page.getByRole("button", { name: m.settingsExceptionsSave() }));
  await expect
    .poll(() => sent(bridge))
    .toEqual([
      {
        op: "add",
        title: "Reviews",
        text: "Reviews",
        scope: "captain",
        model: "openai-codex/gpt-6.1-terra",
        reason: m.settingsKnowledgeNoteDefault(),
      },
    ]);

  // Escape closes the form and gives focus back; Settings stays open.
  const edit = page.getByRole("button", {
    name: m.settingsExceptionsEditLabel({ name: "Performance work" }),
  });
  await userEvent.click(edit);
  await userEvent.keyboard("{Escape}");
  await expect.element(edit).toHaveFocus();
  expect(lane().querySelector("[data-exception-form]")).toBeNull();
  expect(document.querySelector("[data-screen-label]")?.getAttribute("data-screen-label")).toBe(
    "Settings",
  );

  // Edit saves a revision of the rule it shows.
  await userEvent.click(edit);
  await userEvent.selectOptions(
    page.getByRole("combobox", { name: m.settingsExceptionsModel() }),
    "openai-codex/gpt-6.1-terra",
  );
  await userEvent.click(page.getByRole("button", { name: m.settingsExceptionsSave() }));
  await expect
    .poll(() => sent(bridge).at(-1))
    .toEqual({
      op: "revise",
      id: "performance",
      title: "Performance work",
      text: "Making something faster or use less memory.",
      scope: "captain",
      model: "openai-codex/gpt-6.1-terra",
      expectedRevision: 2,
      reason: m.settingsKnowledgeNoteDefault(),
    });

  // Remove asks before it retires the rule.
  await userEvent.click(edit);
  await userEvent.click(
    page.getByRole("button", { name: m.settingsExceptionsRemove(), exact: true }),
  );
  expect(sent(bridge)).toHaveLength(2);
  await userEvent.click(
    page.getByRole("button", { name: m.settingsExceptionsRemove(), exact: true }),
  );
  await expect
    .poll(() => sent(bridge).at(-1))
    .toEqual({
      op: "retire",
      id: "performance",
      expectedRevision: 2,
      reason: m.settingsKnowledgeNoteDefault(),
    });
});
