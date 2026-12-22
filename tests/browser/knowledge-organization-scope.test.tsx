import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * INF-381's approved plan, "Keep a rule for one organization": "offer the
 * choice under the group's name in the rule editor, the Knowledge panel",
 * and done when the editor lists the organization's group, here the
 * stand-in acme-labs, named by its GitHub owner since Kun's change to row 10
 * of the design pass (INF-589). Settings → Knowledge's
 * Project filter and its rule editor list an organization a project belongs
 * to by its group's name, after Everywhere and First mate only and before
 * the single projects; the filter narrows to its rules, and Save keeps a
 * rule for it under its GitHub owner (docs/knowledge.md, "Settings →
 * Knowledge").
 *
 * Layer: the real window drawn on a seeded home booted from the real core,
 * whose collections read lists the organization; the window's change
 * channel is answered by the test and read back.
 */

const INPUT = {
  organization: { owner: "acme-labs" },
  projects: [
    { name: "billing", owner: "acme-labs" },
    { name: "storefront", owner: "acme-labs" },
    { name: "garden", owner: "sam" },
    { name: "notes" },
  ],
  rules: [
    {
      id: "acme-no-devlog",
      title: "No devlog files in Acme Labs repos",
      text: "Keep no devlog files in Acme Labs repositories.",
      forOrganization: true,
    },
    {
      id: "plain-words",
      title: "Plain words",
      text: "Write every card in plain words.",
      forOrganization: false,
    },
  ],
};
const SCOPE = `org:github.com/${INPUT.organization.owner}`;

const one = <T extends Element>(selector: string) => document.querySelector<T>(selector);
const options = (select: HTMLSelectElement | null) =>
  [...(select?.options ?? [])].map((option) => option.text);
const rows = () =>
  [...document.querySelectorAll("[data-list-pane] [data-list-row]")].map((row) =>
    row.getAttribute("data-list-row"),
  );

test("the Project filter and the rule editor offer the organization by its group's name, and Save keeps a rule for it", async () => {
  await openSize();
  const bridge = fakeBridge(await seededHome(INPUT));
  bridge.answer("inf:knowledge:direction:set", (change) => ({
    op: change.op,
    direction: {
      id: "d-k7q2xm",
      kind: "direction",
      text: change.op === "retire" ? "" : change.text,
      scope: SCOPE,
      scopeName: INPUT.organization.owner,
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
  await expect.poll(rows).toEqual(expect.arrayContaining(["acme-no-devlog", "plain-words"]));

  const filter = () => one<HTMLSelectElement>("[data-knowledge-scope-select]");
  const listed = options(filter());
  const named = listed.indexOf(INPUT.organization.owner);
  expect(listed.slice(0, 4)).toEqual([
    "All projects",
    "Everywhere",
    "First mate only",
    INPUT.organization.owner,
  ]);
  expect(listed.slice(named + 1)).toEqual(
    expect.arrayContaining(["billing", "garden", "notes", "storefront"]),
  );
  await userEvent.selectOptions(page.elementLocator(filter() as Element), SCOPE);
  await expect.poll(rows).toEqual(["acme-no-devlog"]);

  await userEvent.click(page.elementLocator(one("[data-knowledge-new-rule]") as Element));
  const scope = () => one<HTMLSelectElement>("[data-knowledge-editor-scope]");
  await expect
    .poll(() => options(scope()).slice(0, 3))
    .toEqual(["First mate only", "Everywhere", INPUT.organization.owner]);
  expect(options(scope()).slice(3)).toEqual(
    expect.arrayContaining(["billing", "garden", "notes", "storefront"]),
  );
  const editor = page.elementLocator(one("[data-knowledge-editor]") as Element);
  await userEvent.selectOptions(page.elementLocator(scope() as Element), SCOPE);
  await userEvent.fill(
    editor.getByRole("textbox", { name: "Rule (markdown)", exact: true }),
    "Never deploy Acme Labs production on a five-minute boundary.",
  );
  await userEvent.click(editor.getByRole("button", { name: "Save rule", exact: true }));

  await expect.poll(() => one("[data-knowledge-editor]")).toBeNull();
  expect(bridge.requests("inf:knowledge:direction:set")).toEqual([
    [
      {
        op: "add",
        text: "Never deploy Acme Labs production on a five-minute boundary.",
        scope: SCOPE,
        reason: "Written in Settings",
      },
    ],
  ]);
});
