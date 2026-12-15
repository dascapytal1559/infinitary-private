import type { PanelKnowledgeDirectionRow, PanelProps } from "@infinitary/contracts";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import type { DirectionNote } from "../../src/panels/knowledge/browser";
import KnowledgePanel from "../../src/panels/knowledge/panel";
import {
  DirectionEditor,
  DirectionRetire,
} from "../../src/renderer/src/settings/KnowledgeDirectionEditor";

vi.mock("../../src/panels/knowledge/panel.css", () => ({ default: "" }));

/**
 * The captain: "lets add knowledge as a page in settings", with the rules
 * edited there: New rule, Edit with a revision check, Retire after a question,
 * and the Knowledge panel's rows opening Settings → Knowledge.
 *
 * Layer: the editor and the panel in a page, with the window's change channel
 * and the panel's point as stand-ins that record what they were asked.
 */

const NOTE = {
  id: "plain-words",
  kind: "direction",
  title: "Plain words",
  text: "Write every card in plain words.",
  scope: "captain",
  scopeName: "First mate only",
  origin: "captain-turn",
  authority: "instruction",
  revision: 3,
  updatedAt: 1,
  retired: false,
  createdAt: 1,
  history: [],
  page: 0,
  total: 1,
} as unknown as DirectionNote;

let mounted: { host: HTMLElement; root: Root } | null = null;
const setDirection = vi.fn(async (_change: unknown) => ({}));

afterEach(() => {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted = null;
  setDirection.mockReset();
  setDirection.mockResolvedValue({});
});

function mount(node: React.ReactNode): HTMLElement {
  (window as unknown as { infinitary: unknown }).infinitary = { knowledge: { setDirection } };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted = { host, root };
  flushSync(() => root.render(node));
  return host;
}

function type(element: Element, value: string) {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, "value")?.set;
  flushSync(() => {
    set?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("Save on an edited rule revises it at the revision the page read, with the new scope", async () => {
  const done = vi.fn();
  const host = mount(
    <DirectionEditor
      note={NOTE}
      scopes={[{ scope: "3f9a0c12", name: "harbor", private: false, concepts: 0, findings: 0 }]}
      onDone={done}
    />,
  );
  type(host.querySelector("textarea") as Element, "Write every card in plain words, always.");
  flushSync(() => {
    const select = host.querySelector<HTMLSelectElement>("[data-knowledge-editor-scope]");
    if (select) select.value = "3f9a0c12";
    select?.dispatchEvent(new Event("change", { bubbles: true }));
  });
  host.querySelector("form")?.requestSubmit();
  await expect.poll(() => setDirection.mock.calls.length).toBe(1);
  expect(setDirection.mock.calls[0]?.[0]).toEqual({
    op: "revise",
    id: "plain-words",
    text: "Write every card in plain words, always.",
    title: "Plain words",
    scope: "3f9a0c12",
    until: null,
    expectedRevision: 3,
    reason: "Written in Settings",
  });
  await expect.poll(() => done.mock.calls.length).toBe(1);
});

test("a new rule is added with no id of its own and no revision to check, and Escape closes the editor unsaved", async () => {
  const done = vi.fn();
  const host = mount(<DirectionEditor note={null} scopes={[]} onDone={done} />);
  type(host.querySelector("textarea") as Element, "Keep replies short.");
  host.querySelector("form")?.requestSubmit();
  await expect.poll(() => setDirection.mock.calls.length).toBe(1);
  expect(setDirection.mock.calls[0]?.[0]).toEqual({
    op: "add",
    text: "Keep replies short.",
    scope: "captain",
    reason: "Written in Settings",
  });
  const pressed = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  host.querySelector("form")?.dispatchEvent(pressed);
  expect(pressed.defaultPrevented).toBe(true);
  await expect.poll(() => done.mock.calls.length).toBeGreaterThan(1);
});

test("Retire asks first, Keep sends nothing, and Retire after the question sends the retire at that revision", async () => {
  const host = mount(<DirectionRetire note={NOTE} />);
  const click = (selector: string) =>
    flushSync(() => host.querySelector<HTMLElement>(selector)?.click());
  click("[data-knowledge-retire]");
  expect(host.querySelector("[data-knowledge-retire-ask]")).not.toBeNull();
  expect(setDirection).not.toHaveBeenCalled();
  click("[data-knowledge-retire-confirm]");
  await expect.poll(() => setDirection.mock.calls.length).toBe(1);
  expect(setDirection.mock.calls[0]?.[0]).toEqual({
    op: "retire",
    id: "plain-words",
    expectedRevision: 3,
    reason: "Written in Settings",
  });
});

test("the Knowledge panel's rule row opens Settings → Knowledge on that rule", async () => {
  const row: PanelKnowledgeDirectionRow = {
    id: "harbor-release",
    kind: "direction",
    text: "Do not publish a Harbor release until I approve its release card.",
    scope: "captain",
    scopeName: "First mate only",
    origin: "captain-turn",
    authority: "instruction",
    revision: 1,
    updatedAt: 1,
  };
  const openSettings = vi.fn(async () => true);
  const props = {
    id: "knowledge",
    reads: {
      subscribe: (name: string, ...rest: unknown[]) => {
        const listener = rest.find((each) => typeof each === "function") as (v: unknown) => void;
        if (name === "knowledge.directions")
          queueMicrotask(() =>
            listener({ state: "ready", scope: "all", rows: [row], total: 1, page: 0 }),
          );
        if (name === "knowledge.collections")
          queueMicrotask(() => listener({ state: "ready", collections: [] }));
        return () => {};
      },
    },
    rail: { collapsed: false, show: () => {}, summarize: () => {} },
    asks: { subscribe: () => () => {}, onFocus: () => () => {} },
    point: { openSettings },
  } as unknown as PanelProps;
  const host = mount(<KnowledgePanel {...props} />);
  await expect
    .poll(() => host.querySelector('[data-knowledge-direction="harbor-release"]'))
    .not.toBeNull();
  flushSync(() =>
    host.querySelector<HTMLElement>('[data-knowledge-direction="harbor-release"]')?.click(),
  );
  expect(openSettings).toHaveBeenCalledWith("knowledge", "d:harbor-release");
});
