import type {
  PanelCard,
  PanelKnowledgeCollections,
  PanelReads,
  PanelView,
  StoreValue,
} from "@infinitary/contracts";
import * as m from "@shared/i18n/messages.generated";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import KnowledgeBrowser, {
  type BrowserExtras,
  type BrowserSplit,
  type DirectionNote,
} from "../../../panels/knowledge/browser";
import browserCss from "../../../panels/knowledge/browser.css?raw";
import { useShellStore } from "../app/store";
import { Button } from "../design";
import { panelPoint } from "../plugins/panelPoint";
import { useLitTaskId } from "../plugins/point/litTask";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { DirectionEditor, DirectionRetire } from "./KnowledgeDirectionEditor";
import { KnowledgeSplitDivider } from "./KnowledgeSplitDivider";
import {
  DEFAULT_KNOWLEDGE_LIST_SHARE,
  knowledgeSplitCssValue,
  readKnowledgeSplit,
  writeKnowledgeSplit,
} from "./knowledgeSplit";

/**
 * Settings → Knowledge (docs/knowledge.md, "Settings → Knowledge"): the
 * knowledge browser the Knowledge panel opens, in a Settings tab, reading
 * through the window's own read executor as a panel's page does, with the
 * rule editor around its Directions. Every other tab reads only.
 */

/** A panel's `reads`, answered by the window's own executor. */
const reads: PanelReads = {
  subscribe: ((name: string, second: unknown, third?: unknown) => {
    const [args, listener] =
      typeof third === "function"
        ? [second, third as (value: unknown) => void]
        : [{}, second as (value: unknown) => void];
    return appReadExecutor().subscribe(name, args as Record<string, unknown>, {
      onValue: listener,
      onError: () => {},
    });
  }) as PanelReads["subscribe"],
};

const BROWSER_POINT_READS = ["tasks.board", "tasks.search"];
const KEPT: StoreValue = { tab: "directions", scope: "all" };

/**
 * What an item names, as the browser's own ask: `d:<id>` a rule,
 * `tab:<tab>` a tab, `entry:<id>[@revision]` an entry at a revision.
 */
export function knowledgeAsk(item: string): StoreValue | null {
  const rule = /^d:([a-z0-9][a-z0-9-]{0,63})$/.exec(item);
  if (rule) return { direction: rule[1] ?? "", focus: "inspector", scope: "all" };
  const tab = /^tab:(directions|graph|concepts|findings)$/.exec(item);
  if (tab) return { tab: tab[1] ?? "directions", scope: "all", focus: "pane" };
  const entry = /^entry:([cf]-[a-z0-9]{6})(?:@([1-9][0-9]*))?$/.exec(item);
  if (entry) {
    return {
      entry: entry[1] ?? "",
      focus: "inspector",
      ...(entry[2] ? { revision: Number(entry[2]) } : {}),
    };
  }
  return null;
}

type Editing = { mode: "new" } | { mode: "edit"; note: DirectionNote };

export function KnowledgeTab() {
  const item = useShellStore((s) =>
    s.settingsItem?.section === "knowledge" ? s.settingsItem.item : null,
  );
  const [arrival, setArrival] = useState<{ revision: number; data: StoreValue }>({
    revision: 1,
    data: null,
  });
  // A place Settings was opened at is taken once, as a card put up again.
  useEffect(() => {
    if (item === null) return;
    useShellStore.getState().clearSettingsItem();
    const data = knowledgeAsk(item);
    if (data) setArrival((current) => ({ revision: current.revision + 1, data }));
  }, [item]);

  const card = useMemo<PanelCard>(
    () => ({
      id: "settings",
      data: arrival.data,
      revision: arrival.revision,
      kept: KEPT,
      keep: async () => {},
    }),
    [arrival],
  );
  const page = useRef<HTMLDivElement>(null);
  const point = useMemo(
    () =>
      panelPoint("knowledge", {
        reads: BROWSER_POINT_READS,
        // Settings is the window itself: a press here is the captain's own.
        gate: async () => true,
        frame: () => null,
        at: () => page.current,
      }),
    [],
  );
  const litTaskId = useLitTaskId();
  const view = useMemo<PanelView>(
    () => ({ openTaskIds: [], shownTaskId: null, litTaskId, focusedProjectId: null }),
    [litTaskId],
  );

  const [editing, setEditing] = useState<Editing | null>(null);
  // The button that opened the editor, focused again once it closes: Save,
  // Cancel and Escape take the editor's controls away, and Settings has no
  // lost-focus landing, so focus would rest on the page's body. A control the
  // person moved to meanwhile keeps focus.
  const opener = useRef<string | null>(null);
  useEffect(() => {
    const selector = opener.current;
    if (editing || !selector) return;
    opener.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    page.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [editing]);
  // An Escape the browser used - from the inspector back to the pane, or
  // clearing Find - goes no further, so Settings around it stays open. The
  // browser takes its key on the window before the page hears it and says so
  // by preventing its default; the window's own Escape (App.tsx) closes
  // Settings whatever was prevented, so only stopping the key here keeps it.
  // A listener of the page's own, not React's onKeyDown: going back can
  // remove the focused section before React hears the key (a narrow page
  // swaps the inspector for the pane), and React then hands it to no handler.
  useEffect(() => {
    const root = page.current;
    if (!root) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.defaultPrevented) event.stopPropagation();
    };
    root.addEventListener("keydown", onKey);
    return () => root.removeEventListener("keydown", onKey);
  }, []);
  // A retired rule has no Edit or Retire, so the keyboard goes to its
  // inspector's shown section, where Enter on a rule's row puts it.
  const onRetired = useCallback(() => {
    page.current
      ?.querySelector<HTMLElement>(
        '[data-knowledge-inspector] [data-knowledge-section][tabindex="0"]',
      )
      ?.focus();
  }, []);
  const [collections, setCollections] = useState<PanelKnowledgeCollections | null>(null);
  useEffect(() => reads.subscribe("knowledge.collections", setCollections), []);
  const scopes = collections?.state === "ready" ? collections.collections : [];
  const canEdit = typeof window.infinitary.knowledge.setDirection === "function";
  const [listShare, setListShare] = useState<number>(() => readKnowledgeSplit());
  const [dragging, setDragging] = useState(false);

  const onSplitChange = useCallback((next: number, commit: boolean) => {
    setListShare(next);
    if (commit) writeKnowledgeSplit(next);
  }, []);
  const onSplitReset = useCallback(() => {
    setListShare(DEFAULT_KNOWLEDGE_LIST_SHARE);
    writeKnowledgeSplit(null);
  }, []);

  const split: BrowserSplit = {
    listShare: knowledgeSplitCssValue(listShare),
    dragging,
    divider: (bodyRef) => (
      <KnowledgeSplitDivider
        share={listShare}
        bodyRef={bodyRef}
        onChange={onSplitChange}
        onReset={onSplitReset}
        onDragging={setDragging}
      />
    ),
  };

  const extras: BrowserExtras = {
    split,
    ...(canEdit
      ? {
          chrome: (
            <Button
              variant="secondary"
              size="sm"
              data-knowledge-new-rule=""
              onClick={() => setEditing({ mode: "new" })}
            >
              {m.settingsKnowledgeNewRule()}
            </Button>
          ),
          directionActions: (note: DirectionNote) =>
            note.retired ? null : (
              <div className="fm-kb-chips" data-knowledge-rule-actions="">
                <Button
                  variant="secondary"
                  size="sm"
                  data-knowledge-edit=""
                  onClick={() => setEditing({ mode: "edit", note })}
                >
                  {m.settingsKnowledgeEdit()}
                </Button>
                <DirectionRetire note={note} onRetired={onRetired} />
              </div>
            ),
          editor: editing ? (
            // The editor copies its fields from its rule only when it mounts, so
            // each rule and New rule get an editor of their own: New rule pressed
            // while a rule is open starts empty instead of saving that rule's
            // words as a new rule.
            <DirectionEditor
              key={editing.mode === "edit" ? `edit:${editing.note.id}` : "new"}
              note={editing.mode === "edit" ? editing.note : null}
              scopes={scopes}
              onDone={() => {
                opener.current =
                  editing.mode === "edit" ? "[data-knowledge-edit]" : "[data-knowledge-new-rule]";
                setEditing(null);
              }}
            />
          ) : null,
        }
      : {}),
  };

  return (
    <div
      ref={page}
      data-knowledge-settings=""
      style={{ height: "calc(100vh - 220px)", minHeight: 420, display: "flex" }}
    >
      <style>{browserCss}</style>
      <KnowledgeBrowser card={card} reads={reads} point={point} view={view} extras={extras} />
    </div>
  );
}
