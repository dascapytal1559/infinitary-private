import type {
  PanelCard,
  PanelKnowledgeCollections,
  PanelReads,
  PanelView,
  StoreValue,
} from "@infinitary/contracts";
import * as m from "@shared/i18n/messages.generated";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  BrowserEditor,
  BrowserSplit,
  DirectionNote,
} from "../../../panels/knowledge/browserSlots";
import KnowledgeBrowser from "../../../panels/knowledge/cards/browser";
import { knowledgeAsk } from "../../../panels/knowledge/place";
import { useShellStore } from "../app/store";
import { Button } from "../design";
import { panelPoint } from "../plugins/panelPoint";
import { useLitTaskId } from "../plugins/point/litTask";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { DirectionEditor, DirectionRetire } from "./KnowledgeDirectionEditor";
import { KnowledgeSplitDivider } from "./KnowledgeSplitDivider";
import { useKnowledgeOnScreen } from "./knowledgeOnScreen";
import {
  DEFAULT_KNOWLEDGE_LIST_SHARE,
  knowledgeSplitCssValue,
  readKnowledgeSplit,
  writeKnowledgeSplit,
} from "./knowledgeSplit";
import { SECTION_FILLS_CARD } from "./settingRows";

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

  const [editing, setEditing] = useState<Editing | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const keep = useKnowledgeOnScreen({
    reads,
    page,
    born: KEPT,
    editing: editing?.mode === "edit" ? editing.note : (editing?.mode ?? null),
  });
  const card = useMemo<PanelCard>(
    () => ({
      id: "settings",
      data: arrival.data,
      revision: arrival.revision,
      kept: KEPT,
      keep,
    }),
    [arrival, keep],
  );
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

  const body = useRef<HTMLDivElement>(null);
  const split: BrowserSplit = {
    body: {
      ref: body,
      style: { "--kb-list-share": knowledgeSplitCssValue(listShare) } as CSSProperties,
      "data-knowledge-split": "",
      "data-knowledge-resizing": dragging ? "" : undefined,
    },
    divider: (
      <KnowledgeSplitDivider
        share={listShare}
        bodyRef={body}
        onChange={onSplitChange}
        onReset={onSplitReset}
        onDragging={setDragging}
      />
    ),
  };

  const editor: BrowserEditor | undefined = canEdit
    ? {
        newRule: (
          <Button
            variant="secondary"
            size="sm"
            data-knowledge-new-rule=""
            onClick={() => setEditing({ mode: "new" })}
          >
            {m.settingsKnowledgeNewRule()}
          </Button>
        ),
        actions: (note) =>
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
        form: editing ? (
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
    : undefined;

  return (
    <div ref={page} data-knowledge-settings="" style={{ ...SECTION_FILLS_CARD, display: "flex" }}>
      <KnowledgeBrowser
        card={card}
        reads={reads}
        point={point}
        view={view}
        split={split}
        editor={editor}
      />
    </div>
  );
}
