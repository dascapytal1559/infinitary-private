import type { InvokeResponse } from "@shared/ipc";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * A defect found reading the Knowledge page: Save, Cancel and Escape closed
 * the rule editor and Retire turned into its question, and each took away the
 * button that held focus, so focus fell to the page's body. Focus goes back
 * to the Edit or New rule that opened the editor, the question opens on Keep,
 * Keep goes back to Retire, a refusal keeps the question's Retire, and a
 * retired rule's inspector takes focus on its shown section (AGENTS.md:
 * every feature works from the keyboard; docs/knowledge.md, "Settings →
 * Knowledge").
 *
 * Layer: the real window drawn on a seeded home holding one rule, driven by
 * keys, with the window's change channel answered by the test.
 */

const RULE = {
  id: "plain-words",
  title: "Plain words",
  text: "Write every card in plain words.",
} as const;

const one = <T extends Element>(selector: string) => document.querySelector<T>(selector);

/** What holds focus, by its hook on the page, else its words; `body` when nothing does. */
function focusName(): string {
  const active = document.activeElement;
  if (!active || active === document.body) return "body";
  if (active.matches("[data-list-action] button")) return "new-rule";
  for (const hook of [
    "data-knowledge-edit",
    "data-knowledge-new-rule",
    "data-knowledge-retire",
    "data-knowledge-retire-confirm",
    "data-knowledge-section",
  ]) {
    const value = active.getAttribute(hook);
    const name = hook.replace("data-knowledge-", "");
    if (value !== null) return value ? `${name}:${value}` : name;
  }
  return active.textContent?.trim() || active.tagName.toLowerCase();
}

/** Puts focus on `element` and presses `keys` there, as the person does. */
async function pressOn(element: Element | null | undefined, keys: string): Promise<void> {
  if (!(element instanceof HTMLElement)) throw new Error("Nothing to press");
  element.focus();
  await userEvent.keyboard(keys);
}

function editorButton(name: string): Promise<Element> {
  return page
    .elementLocator(one("[data-knowledge-editor]") as Element)
    .getByRole("button", { name, exact: true })
    .findElement();
}

test("the rule editor and Retire's question keep the keyboard's focus on a control", async () => {
  await openSize();
  const home = await seededHome(RULE);
  const bridge = fakeBridge(home);
  const asked = home["inf:knowledge:direction"];
  if (typeof asked !== "function") throw new Error("The home reads no rule");
  const ruleRead = await asked({ id: RULE.id, page: 0 });
  if (ruleRead.state !== "ready") throw new Error("The home's rule is not ready");
  let retired = false;
  bridge.answer("inf:knowledge:direction", () =>
    retired ? { ...ruleRead, direction: { ...ruleRead.direction, retired: true } } : ruleRead,
  );
  let refuse = false;
  bridge.answer("inf:knowledge:direction:set", (change) => {
    if (refuse) throw new Error("Knowledge is busy; try again.");
    return {
      op: change.op,
      direction: {
        ...ruleRead.direction,
        text: change.op === "retire" ? ruleRead.direction.text : change.text,
      },
    } as InvokeResponse<"inf:knowledge:direction:set">;
  });
  await openWindow(bridge);

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  await userEvent.click(tabs.getByRole("tab", { name: "Knowledge", exact: true }));
  await expect.poll(() => one(`[data-list-row="${RULE.id}"]`)).not.toBeNull();
  // The list page keeps focus on the row it opened (docs/renderer.md, "List pages").
  await pressOn(one(`[data-list-row="${RULE.id}"]`), "{Enter}");
  await expect.poll(() => one("[data-knowledge-edit]")).not.toBeNull();
  expect(document.activeElement).toBe(one(`[data-list-row="${RULE.id}"]`));

  // Every way out of the editor, from each button that opens it: the rule's
  // Edit, and the list's + beside Find, which starts a new rule.
  const openers = { edit: "[data-knowledge-edit]", "new-rule": "[data-list-action] button" };
  for (const opener of ["edit", "new-rule"] as const) {
    for (const close of ["Escape", "Cancel", "Save"] as const) {
      await pressOn(one(openers[opener]), "{Enter}");
      await expect.poll(() => one("[data-knowledge-editor]")).not.toBeNull();
      if (close === "Escape") {
        await userEvent.keyboard("{Escape}");
      } else {
        if (close === "Save" && opener === "new-rule") {
          await userEvent.fill(
            page
              .elementLocator(one("[data-knowledge-editor]") as Element)
              .getByRole("textbox", { name: m.settingsKnowledgeRuleText(), exact: true }),
            "Keep replies short.",
          );
        }
        const button = await editorButton(
          close === "Save" ? m.settingsKnowledgeSave() : m.settingsKnowledgeCancel(),
        );
        await pressOn(button, "{Enter}");
      }
      await expect.poll(() => one("[data-knowledge-editor]")).toBeNull();
      await expect.poll(focusName, { message: `${close} from ${opener}` }).toBe(opener);
    }
  }

  // Retire's question opens on Keep, and Keep goes back to Retire.
  await pressOn(one("[data-knowledge-retire]"), "{Enter}");
  await expect.poll(() => one("[data-knowledge-retire-ask]")).not.toBeNull();
  await expect.poll(focusName).toBe(m.settingsKnowledgeKeep());
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => one("[data-knowledge-retire-ask]")).toBeNull();
  await expect.poll(focusName).toBe("retire");

  // A refused Retire keeps focus on the question's Retire, beside the refusal.
  refuse = true;
  await userEvent.keyboard("{Enter}");
  await expect.poll(focusName).toBe(m.settingsKnowledgeKeep());
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(focusName()).toBe("retire-confirm");
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => one('[data-knowledge-retire-ask] [role="alert"]')?.textContent)
    .toBe(m.settingsKnowledgeRefusedOther());
  expect(focusName()).toBe("retire-confirm");

  // A Retire that goes through lands on the rule's shown section, which keeps
  // focus once the page reads the rule retired and draws no Edit or Retire.
  refuse = false;
  await userEvent.keyboard("{Enter}");
  await expect.poll(focusName).toBe("section:overview");
  retired = true;
  bridge.push("inf:event", { type: "knowledge_changed" });
  await expect.poll(() => one("[data-knowledge-rule-actions]")).toBeNull();
  expect(focusName()).toBe("section:overview");
});
