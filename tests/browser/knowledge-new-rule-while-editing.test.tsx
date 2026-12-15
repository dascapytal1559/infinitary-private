import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * A defect found reading the Knowledge page: pressing New rule while a rule's
 * editor was open kept that rule's words in the fields, and Save then added
 * a copy of the rule instead of a new one (docs/knowledge.md, "Settings →
 * Knowledge"). New rule opens an empty editor, and Save adds only what was
 * written there.
 *
 * Layer: the real window drawn on a seeded home holding one rule, with the
 * window's change channel answered by the test and read back.
 */

const RULE = {
  id: "plain-words",
  title: "Plain words",
  text: "Write every card in plain words.",
} as const;

const one = <T extends Element>(selector: string) => document.querySelector<T>(selector);

test("New rule while a rule's editor is open opens an empty editor, and Save adds only the new rule", async () => {
  await openSize();
  const bridge = fakeBridge(await seededHome(RULE));
  bridge.answer("inf:knowledge:direction:set", (change) => ({
    op: change.op,
    direction: {
      id: "d-k7q2xm",
      kind: "direction",
      text: change.op === "retire" ? "" : change.text,
      scope: "captain",
      scopeName: "First mate only",
      origin: "captain-turn",
      authority: "instruction",
      revision: 1,
      updatedAt: Date.UTC(2026, 11, 16, 9, 0),
    },
  }));
  await openWindow(bridge);

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  await userEvent.click(tabs.getByRole("tab", { name: "Knowledge", exact: true }));
  await expect.poll(() => one(`[data-knowledge-row="${RULE.id}"]`)).not.toBeNull();
  await userEvent.click(page.elementLocator(one(`[data-knowledge-row="${RULE.id}"]`) as Element));
  await expect.poll(() => one("[data-knowledge-edit]")).not.toBeNull();
  await userEvent.click(page.elementLocator(one("[data-knowledge-edit]") as Element));

  const editor = page.elementLocator(one("[data-knowledge-editor]") as Element);
  const words = editor.getByRole("textbox", { name: "Rule (markdown)", exact: true });
  await expect.element(words).toHaveValue(RULE.text);
  await userEvent.fill(words, "Write every card in plain words, always.");

  await userEvent.click(page.elementLocator(one("[data-knowledge-new-rule]") as Element));
  const fields = () =>
    [...(one("[data-knowledge-editor]")?.querySelectorAll("input, textarea") ?? [])].map(
      (field) => (field as HTMLInputElement | HTMLTextAreaElement).value,
    );
  await expect.poll(fields).toEqual(["", "", "", ""]);

  const fresh = page.elementLocator(one("[data-knowledge-editor]") as Element);
  await userEvent.fill(
    fresh.getByRole("textbox", { name: "Rule (markdown)", exact: true }),
    "Keep replies short.",
  );
  await userEvent.click(fresh.getByRole("button", { name: "Save rule", exact: true }));

  await expect.poll(() => one("[data-knowledge-editor]")).toBeNull();
  expect(bridge.requests("inf:knowledge:direction:set")).toEqual([
    [{ op: "add", text: "Keep replies short.", scope: "captain", reason: "Written in Settings" }],
  ]);
});
