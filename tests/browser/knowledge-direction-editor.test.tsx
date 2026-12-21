import type { PanelKnowledgeDirectionRow, PanelProps } from "@infinitary/contracts";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import type { DirectionNote } from "../../src/panels/knowledge/browserSlots";
import KnowledgePanel from "../../src/panels/knowledge/panel";
import {
  DirectionEditor,
  DirectionRetire,
} from "../../src/renderer/src/settings/KnowledgeDirectionEditor";
import { inLanguage, setCurrentLanguage } from "../../src/shared/i18n/current";
import * as m from "../../src/shared/i18n/messages.generated";

vi.mock("../../src/panels/knowledge/panel.css", () => ({ default: "" }));

/**
 * The captain: "lets add knowledge as a page in settings", with the rules
 * edited there: New rule, Edit with a revision check, Retire after a question,
 * and the Knowledge panel's rows opening Settings → Knowledge.
 *
 * Layer: the editor and the panel in a page, with the window's change channel,
 * its one-shot reads and the panel's point as stand-ins that record what they
 * were asked.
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

/** A rule kept until a task that closed without shipping, as the core keeps it. */
const KEPT_UNTIL = {
  ...NOTE,
  id: "harbor-release-hold",
  title: "Hold Harbor releases",
  text: "Do not publish a Harbor release until its notes are checked.",
  until: { taskId: "harbor-release-notes", key: "HAR-12" },
} as DirectionNote;

let mounted: { host: HTMLElement; root: Root } | null = null;
const setDirection = vi.fn(async (_change: unknown) => ({}));
/** The window's one-shot reads, answered per read name. */
let answers: Record<string, unknown> = {};
const read = vi.fn(async (name: string, _args: unknown) => answers[name]);

afterEach(() => {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted = null;
  setDirection.mockReset();
  setDirection.mockResolvedValue({});
  read.mockClear();
  answers = {};
  setCurrentLanguage("en");
});

function mount(node: React.ReactNode): HTMLElement {
  (window as unknown as { infinitary: unknown }).infinitary = {
    knowledge: { setDirection },
    plugins: { read },
  };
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

/**
 * INF-169: a rule whose Keep until task closed without meeting it still
 * stands with that task, and the core refuses any change that names a closed
 * task. Save names the task only when Keep until changed, so such a rule
 * saves and keeps its task; emptying the field clears it.
 */
test.each([
  { field: "left as HAR-12", typed: null, sent: "kept" },
  { field: "emptied", typed: "", sent: null },
  { field: "changed to HAR-31", typed: "HAR-31", sent: { task: "HAR-31" } },
])("Save with Keep until $field sends $sent as its until", async ({ typed, sent }) => {
  const host = mount(<DirectionEditor note={KEPT_UNTIL} scopes={[]} onDone={() => {}} />);
  const [, untilField] = host.querySelectorAll("input");
  expect(untilField?.value).toBe("HAR-12");
  if (typed !== null) type(untilField as Element, typed);
  type(
    host.querySelector("textarea") as Element,
    "Do not publish a Harbor release until its notes are checked twice.",
  );
  host.querySelector("form")?.requestSubmit();
  await expect.poll(() => setDirection.mock.calls.length).toBe(1);
  const change = setDirection.mock.calls[0]?.[0] as Record<string, unknown>;
  expect("until" in change ? change.until : "kept").toEqual(sent);
  expect(change).toMatchObject({ op: "revise", id: "harbor-release-hold", expectedRevision: 3 });
});

/**
 * The goal of INF-169: a refusal the person sees is in their language and
 * says what to do. The core's refusal is English for the first mate, so the
 * editor words its own from what it reads again, here in German.
 */
test.each([
  {
    cause: "Keep until names no task",
    typed: "HAR-404",
    refusal: "No task HAR-404: until names an open task by its key. Nothing was saved.",
    reads: { "tasks.keys": [] },
    words: () => m.settingsKnowledgeRefusedNoTask({ task: "HAR-404" }),
  },
  {
    cause: "Keep until names a closed task",
    typed: "HAR-31",
    refusal:
      "HAR-31 is closed (cancelled): until names an open task whose finish retires the direction. Nothing was saved.",
    reads: { "tasks.keys": [{ key: "HAR-31", status: "done" }] },
    words: () => m.settingsKnowledgeRefusedClosedTask({ task: "HAR-31" }),
  },
  {
    cause: "the rule moved on",
    typed: null,
    refusal: "d:harbor-release-hold is at revision 4 now; read it again before changing it.",
    reads: {
      "knowledge.direction": { state: "ready", direction: { ...KEPT_UNTIL, revision: 4 } },
    },
    words: () => m.settingsKnowledgeRefusedChanged(),
  },
  {
    cause: "the rule was retired",
    typed: null,
    refusal: "d:harbor-release-hold is at revision 4 now; read it again before changing it.",
    reads: {
      "knowledge.direction": {
        state: "ready",
        direction: { ...KEPT_UNTIL, revision: 4, retired: true },
      },
    },
    words: () => m.settingsKnowledgeRefusedChanged(),
  },
  {
    cause: "nothing the window reads explains it",
    typed: null,
    refusal: "Knowledge could not be read. Nothing was saved.",
    reads: { "knowledge.direction": { state: "ready", direction: KEPT_UNTIL } },
    words: () => m.settingsKnowledgeRefusedOther(),
  },
])("a Save refused because $cause shows the editor's own words in German", async (row) => {
  setCurrentLanguage("de");
  answers = row.reads;
  setDirection.mockRejectedValue(
    new Error(`Error invoking remote method 'inf:knowledge:direction:set': Error: ${row.refusal}`),
  );
  const done = vi.fn();
  const host = mount(<DirectionEditor note={KEPT_UNTIL} scopes={[]} onDone={done} />);
  if (row.typed !== null) type(host.querySelectorAll("input")[1] as Element, row.typed);
  host.querySelector("form")?.requestSubmit();
  await expect
    .poll(() => host.querySelector("[data-knowledge-editor-error]")?.textContent)
    .toBe(inLanguage("de", row.words));
  expect(done).not.toHaveBeenCalled();
});

test("a Retire refused because the rule moved on shows the editor's own words", async () => {
  answers = {
    "knowledge.direction": { state: "ready", direction: { ...KEPT_UNTIL, revision: 4 } },
  };
  setDirection.mockRejectedValue(
    new Error("d:harbor-release-hold is at revision 4 now; read it again before changing it."),
  );
  const host = mount(<DirectionRetire note={KEPT_UNTIL} />);
  const click = (selector: string) =>
    flushSync(() => host.querySelector<HTMLElement>(selector)?.click());
  click("[data-knowledge-retire]");
  click("[data-knowledge-retire-confirm]");
  await expect
    .poll(() => host.querySelector('[data-knowledge-retire-ask] [role="alert"]')?.textContent)
    .toBe(m.settingsKnowledgeRefusedChanged());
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
    rail: { collapsed: false, show: () => {}, summarize: () => {}, keep: async () => {} },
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
