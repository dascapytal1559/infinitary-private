import type {
  PanelKnowledgeCollections,
  PanelKnowledgeConcepts,
  PanelKnowledgeDirectionRead,
  PanelKnowledgeEntryRead,
  PanelKnowledgeFindings,
  PanelKnowledgeGraph,
} from "@infinitary/contracts";
import * as m from "@shared/i18n/messages.generated";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DirectionNote } from "../../../panels/knowledge/browserSlots";
import { DirectionInspector } from "../../../panels/knowledge/directionInspector";
import { GraphView } from "../../../panels/knowledge/graphView";
import { Inspector, InspectorTaskKeysContext } from "../../../panels/knowledge/inspector";
import { Pager } from "../../../panels/knowledge/lists";
import * as panel from "../../../panels/knowledge/messages.generated";
import {
  askOf,
  entryIdOf,
  type Filter,
  FRESH,
  knowledgeAsk,
  type Place,
  type Selection,
  selectionItem,
  startOf,
  type Tab,
} from "../../../panels/knowledge/place";
import {
  askWords,
  directionsEverywhere,
  directionTitle,
  EVERYWHERE,
} from "../../../panels/knowledge/words";
import type { OpenItem } from "../app/onScreen";
import { useShellStore } from "../app/store";
import { Button, focusWithRing, usePanelTaskKeys } from "../design";
import { panelPoint } from "../plugins/panelPoint";
import { useLitTaskId } from "../plugins/point/litTask";
import { DirectionEditor, DirectionRetire } from "./KnowledgeDirectionEditor";
import { KnowledgeViews } from "./KnowledgeViews";
import { knowledgeReads, useAllDirections, useKnowledgeRead } from "./knowledgeReads";
import { conceptEntry, findingEntry, ruleEntry, ruleGroups } from "./knowledgeRows";
import { type ListGroup, type ListOverview, ListPage } from "./ListPage";
import { useListWidth } from "./listWidth";
import { useReportOpenItem } from "./reportOnScreen";
import "../../../panels/knowledge/browser.css";
import "./knowledgePage.css";

/**
 * Settings → Knowledge (docs/knowledge.md, "Settings → Knowledge"): the list
 * page Settings' registries share, holding the rules, the findings, the
 * concepts or the graph, with the Knowledge panel's own inspectors, graph and
 * pager in its open entry and overview, and the rule editor around the rules.
 */

const BROWSER_POINT_READS = ["tasks.board", "tasks.search"];

/** The one collection findings, concepts and the graph are read from: the first mate's own. */
const KEPT = "captain";

/**
 * Where the page opens: on the rules, every one, nothing open. The page keeps
 * its place while it is shown, and leaving it lets the place go
 * (docs/knowledge.md, "The lists and the inspector").
 */
const START: Place = { ...FRESH, tab: "directions", scope: "all" };

const VIEW_WORDS: Readonly<Record<Tab, () => string>> = {
  directions: () => m.settingsKnowledgeRules(),
  findings: () => panel.knowledgePanelTabFindings(),
  concepts: () => panel.knowledgePanelTabConcepts(),
  graph: () => panel.knowledgePanelTabGraph(),
};

const FILTER_WORDS: Readonly<Record<Filter, () => string>> = {
  all: () => panel.knowledgePanelFilterAll(),
  recheck: () => panel.knowledgePanelStandingRecheck(),
  differing: () => panel.knowledgePanelStandingDiffering(),
};

type Editing = { mode: "new" } | { mode: "edit"; note: DirectionNote };

/**
 * Where focus goes once it is drawn: what an arrival asked for, the open
 * entry's section after a press on the graph took the graph away (`quiet`,
 * since a pointer shows no ring), or the graph's drawing once it is back.
 */
type Landing = "pane" | "find" | "inspector" | "quiet" | "graph";

export function KnowledgeTab() {
  const [place, setPlace] = useState<Place>(START);
  const patch = useCallback(
    (next: Partial<Place>) => setPlace((current) => ({ ...current, ...next })),
    [],
  );
  const [editing, setEditing] = useState<Editing | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const drawing = useRef<HTMLDivElement>(null);
  const { width } = useListWidth();
  // The camera moves on every pointer move; only a settled camera is kept.
  const [camera, setCamera] = useState(place.camera);

  // -- what it reads ------------------------------------------------------------
  const collections = useKnowledgeRead<PanelKnowledgeCollections>("knowledge.collections", {});
  const listed = collections?.state === "ready" ? collections.collections : [];
  const own = listed.find((one) => one.scope === KEPT);
  const scope =
    place.scope === "captain" ||
    place.scope === EVERYWHERE ||
    listed.some((one) => one.scope === place.scope)
      ? (place.scope ?? "all")
      : "all";
  const query = useSettled(place.query).trim();
  const tab = place.tab;
  const rules = useAllDirections(scope, tab === "directions" ? query : "");
  const everyRule = useAllDirections("all", "");
  const findings = useKnowledgeRead<PanelKnowledgeFindings>(
    "knowledge.findings",
    tab === "findings"
      ? {
          scope: KEPT,
          page: place.pages.findings,
          filter: place.filter,
          ...(query ? { query } : {}),
        }
      : null,
  );
  const concepts = useKnowledgeRead<PanelKnowledgeConcepts>(
    "knowledge.concepts",
    tab === "concepts"
      ? { scope: KEPT, page: place.pages.concepts, ...(query ? { query } : {}) }
      : null,
  );
  const focusNode = place.nearby && place.node ? place.node : undefined;
  const graph = useKnowledgeRead<PanelKnowledgeGraph>(
    "knowledge.graph",
    tab === "graph"
      ? {
          scope: KEPT,
          ...(focusNode ? { focus: focusNode, hops: place.hops } : {}),
          ...(query ? { query } : {}),
        }
      : null,
  );
  const selection = place.selection;
  const directionId = selection?.kind === "direction" ? selection.id : null;
  const directionRead = useKnowledgeRead<PanelKnowledgeDirectionRead>(
    "knowledge.direction",
    directionId ? { id: directionId, page: place.directionPage } : null,
  );
  const inspected = entryIdOf(selection);
  const revision = selection?.revision;
  const entryRead = useKnowledgeRead<PanelKnowledgeEntryRead>(
    "knowledge.entry",
    inspected ? { id: inspected, ...(revision ? { revision } : {}) } : null,
  );
  // The current revision beside an earlier one, for the inspector's comparison.
  const currentRead = useKnowledgeRead<PanelKnowledgeEntryRead>(
    "knowledge.entry",
    inspected && revision ? { id: inspected } : null,
  );
  // The graph's own concept, whole, for its Connections list.
  const nodeId = tab === "graph" && place.node !== inspected ? place.node : null;
  const nodeRead = useKnowledgeRead<PanelKnowledgeEntryRead>(
    "knowledge.entry",
    nodeId ? { id: nodeId } : null,
  );

  // The tasks the open entry's words name, so each key in them links.
  const entryWords = useMemo(
    () => [...wordsOf(entryRead), ...wordsOf(directionRead)],
    [entryRead, directionRead],
  );
  const taskOf = usePanelTaskKeys(knowledgeReads, entryWords);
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
  const taskKeys = useMemo(() => ({ taskOf, point, litTaskId }), [taskOf, point, litTaskId]);

  // -- choosing -----------------------------------------------------------------
  const detail = place.detail && selection !== null;
  const opened = detail ? selection.id : null;
  const pick = useCallback(
    (next: Selection, node: string | null, open: boolean) =>
      setPlace((current) => ({
        ...current,
        selection: next,
        directionPage: current.selection?.id === next.id ? current.directionPage : 0,
        node: node ?? startOf(next) ?? current.node,
        section:
          current.selection?.id === next.id &&
          current.selection.kind === next.kind &&
          current.selection.revision === next.revision
            ? current.section
            : "overview",
        detail: open || current.detail,
      })),
    [],
  );
  // An entry the graph opened goes back to the graph, not to a row of the list.
  const fromGraph = useRef(false);
  const onOpen = (id: string | null) => {
    setEditing(null);
    if (id === null) {
      if (fromGraph.current && tab === "graph") setLanding("graph");
      fromGraph.current = false;
      patch({ detail: false });
      return;
    }
    fromGraph.current = false;
    const kind = tab === "directions" ? "direction" : tab === "findings" ? "finding" : "concept";
    pick({ kind, id }, null, true);
  };
  const setView = (view: Tab) => {
    setEditing(null);
    patch({ tab: view, detail: false });
  };

  // -- a place Settings was opened at ---------------------------------------------
  const item = useShellStore((s) =>
    s.settingsItem?.section === "knowledge" ? s.settingsItem.item : null,
  );
  const [landing, setLanding] = useState<Landing | null>(null);
  useEffect(() => {
    if (item === null) return;
    useShellStore.getState().clearSettingsItem();
    const ask = askOf(knowledgeAsk(item));
    setEditing(null);
    setPlace((current) => {
      let next = current;
      if (ask.scope !== null && (!ask.entry || ask.entry.kind === "direction"))
        next = { ...next, scope: ask.scope };
      if (ask.tab)
        next = {
          ...next,
          tab: ask.tab,
          query: "",
          detail: false,
          selection: null,
          pages: { concepts: 0, findings: 0, directions: 0 },
        };
      if (ask.entry) {
        const kind = ask.entry.kind;
        next = {
          ...next,
          tab: kind === "direction" ? "directions" : kind === "finding" ? "findings" : "concepts",
          query: "",
          selection: ask.entry,
          directionPage: 0,
          node: kind === "concept" ? ask.entry.id : next.node,
          section: "overview",
          detail: true,
        };
      }
      return next;
    });
    setLanding(ask.focus);
  }, [item]);
  useEffect(() => {
    if (landing === null) return;
    let frames = 120;
    let frame = 0;
    const land = () => {
      const root = page.current;
      const target =
        landing === "graph"
          ? drawing.current
          : landing === "find"
            ? root?.querySelector<HTMLElement>("[data-list-find]")
            : landing === "inspector" || landing === "quiet"
              ? root?.querySelector<HTMLElement>(
                  '[data-knowledge-aside] [data-knowledge-section][aria-selected="true"]',
                )
              : (root?.querySelector<HTMLElement>('[data-list-row][tabindex="0"]') ??
                root?.querySelector<HTMLElement>('[data-knowledge-tab][aria-selected="true"]'));
      if (target) {
        if (landing === "quiet") target.focus({ preventScroll: true });
        else focusWithRing(target, { preventScroll: true });
        setLanding(null);
      } else if (frames-- > 0) frame = requestAnimationFrame(land);
      else setLanding(null);
    };
    frame = requestAnimationFrame(land);
    return () => cancelAnimationFrame(frame);
  }, [landing]);

  // -- Ask about this -------------------------------------------------------------
  const onAsk = () => {
    const words = askAbout(selection, directionRead, entryRead);
    if (words) void point.draft(words).catch(() => {});
  };

  // -- the rule editor ------------------------------------------------------------
  const canEdit = typeof window.infinitary.knowledge.setDirection === "function";
  const scopes = listed;
  // The button that opened the editor, focused again once it closes: Save,
  // Cancel and Escape take the editor's controls away, and focus would rest on
  // the page's body. A control the person moved to meanwhile keeps focus. The
  // rule's Edit comes back only once its read answers again, so every render
  // until then tries.
  const opener = useRef<string | null>(null);
  useEffect(() => {
    const selector = opener.current;
    if (editing || !selector) return;
    const active = document.activeElement;
    if (active && active !== document.body) {
      opener.current = null;
      return;
    }
    const control = page.current?.querySelector<HTMLElement>(selector);
    if (!control) return;
    opener.current = null;
    control.focus();
  });
  // A retired rule has no Edit or Retire, so the keyboard goes to its shown section.
  const onRetired = useCallback(() => {
    page.current
      ?.querySelector<HTMLElement>('[data-knowledge-aside] [data-knowledge-section][tabindex="0"]')
      ?.focus();
  }, []);
  const newRule = () => {
    opener.current = "[data-list-action] button";
    setEditing({ mode: "new" });
  };
  const ruleActions = (note: DirectionNote) =>
    note.retired || !canEdit ? null : (
      <div className="fm-kb-chips" data-knowledge-rule-actions="">
        <Button
          variant="secondary"
          size="sm"
          data-knowledge-edit=""
          onClick={() => {
            opener.current = "[data-knowledge-edit]";
            setEditing({ mode: "edit", note });
          }}
        >
          {m.settingsKnowledgeEdit()}
        </Button>
        <DirectionRetire note={note} onRetired={onRetired} />
      </div>
    );

  // -- the list -------------------------------------------------------------------
  const ruleRows = rules?.state === "ready" ? rules.rows : [];
  const ruleCount = everyRule?.state === "ready" ? everyRule.total : undefined;
  const groups: ListGroup[] =
    tab === "directions"
      ? ruleGroups(ruleRows, listed)
      : [
          {
            id: tab,
            name: VIEW_WORDS[tab](),
            bare: true,
            entries:
              tab === "findings"
                ? findings?.state === "ready"
                  ? findings.rows.map(findingEntry)
                  : []
                : tab === "concepts"
                  ? concepts?.state === "ready"
                    ? concepts.rows.map(conceptEntry)
                    : []
                  : graph?.state === "ready"
                    ? graph.concepts.map(conceptEntry)
                    : [],
          },
        ];
  const read =
    tab === "directions"
      ? rules
      : tab === "findings"
        ? findings
        : tab === "concepts"
          ? concepts
          : graph;
  const unavailable =
    collections?.state === "unavailable"
      ? collections.reason
      : read?.state === "unavailable"
        ? read.reason
        : null;
  const empty =
    collections === null || read === null
      ? panel.knowledgePanelReading()
      : query
        ? panel.knowledgePanelNoMatch({ query })
        : tab === "directions"
          ? panel.knowledgePanelNoDirections()
          : tab === "findings"
            ? place.filter === "recheck"
              ? panel.knowledgePanelNoRecheckFindings()
              : place.filter === "differing"
                ? panel.knowledgePanelNoDifferingFindings()
                : panel.knowledgePanelNoFindingsRecorded()
            : panel.knowledgePanelNoConcepts();
  const paged =
    tab === "findings" && findings?.state === "ready"
      ? { read: findings, key: "findings" as const }
      : tab === "concepts" && concepts?.state === "ready"
        ? { read: concepts, key: "concepts" as const }
        : null;
  const counts: Partial<Record<Tab, number>> = {
    ...(ruleCount === undefined ? {} : { directions: ruleCount }),
    ...(own ? { findings: own.findings, concepts: own.concepts } : {}),
  };
  const findWords =
    tab === "directions"
      ? m.settingsKnowledgeFindRules({ count: ruleCount ?? 0 })
      : tab === "findings"
        ? m.settingsKnowledgeFindFindings({ count: own?.findings ?? 0 })
        : m.settingsKnowledgeFindConcepts({ count: own?.concepts ?? 0 });

  // -- the open entry -------------------------------------------------------------
  const onShowOnGraph = (concept: string) => {
    setPlace((current) => ({
      ...current,
      tab: "graph",
      selection: { kind: "concept", id: concept },
      node: concept,
      section: "overview",
      detail: false,
      nearby: true,
      query: "",
    }));
    setLanding("graph");
  };
  const entry: ReactNode | null = editing ? (
    // The editor copies its fields from its rule only when it mounts, so each
    // rule and New rule get an editor of their own: New rule pressed while a
    // rule is open starts empty instead of saving that rule's words as new.
    <DirectionEditor
      key={editing.mode === "edit" ? `edit:${editing.note.id}` : "new"}
      note={editing.mode === "edit" ? editing.note : null}
      scopes={scopes}
      onDone={() => setEditing(null)}
    />
  ) : detail ? (
    <Aside>
      <InspectorTaskKeysContext.Provider value={taskKeys}>
        {selection.kind === "direction" ? (
          <DirectionInspector
            read={directionRead}
            section={place.section}
            onSection={(section) => patch({ section })}
            onPage={(directionPage) => patch({ directionPage })}
            onBack={null}
            onAsk={onAsk}
            actions={ruleActions}
          />
        ) : (
          <Inspector
            selection={selection}
            read={entryRead}
            section={place.section}
            onSection={(section) => patch({ section })}
            onSelect={(next) => pick(next, null, true)}
            onShowOnGraph={onShowOnGraph}
            onBack={null}
            current={revision ? currentRead : null}
            onAsk={onAsk}
          />
        )}
      </InspectorTaskKeysContext.Provider>
    </Aside>
  ) : null;

  // -- the overview ---------------------------------------------------------------
  const kept = <p>{m.settingsKnowledgeKeptAbout()}</p>;
  const overview: ListOverview | null =
    collections === null
      ? null
      : tab === "directions"
        ? {
            title: m.settingsKnowledgeRuleCount({ count: ruleCount ?? 0 }),
            lines: (
              <>
                <p>{m.settingsKnowledgeRulesAbout()}</p>
                <div data-knowledge-overview-controls="">
                  {canEdit && (
                    <Button
                      variant="secondary"
                      size="sm"
                      data-knowledge-new-rule=""
                      onClick={() => {
                        opener.current = "[data-knowledge-new-rule]";
                        setEditing({ mode: "new" });
                      }}
                    >
                      <PlusGlyph />
                      {m.settingsKnowledgeNewRule()}
                    </Button>
                  )}
                  <label className="fm-kb-field">
                    <span>{panel.knowledgePanelProject()}</span>
                    <select
                      className="fm-kb-select"
                      data-knowledge-scope-select=""
                      value={scope}
                      disabled={listed.length === 0}
                      onChange={(event) =>
                        patch({
                          scope: event.target.value,
                          selection: null,
                          detail: false,
                        })
                      }
                    >
                      <option value="all">{panel.knowledgePanelAllProjects()}</option>
                      <option value={EVERYWHERE}>{panel.knowledgePanelScopeEverywhere()}</option>
                      {listed.map((option) => (
                        <option key={option.scope} value={option.scope}>
                          {option.private ? directionsEverywhere() : option.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </>
            ),
            sections: [
              {
                title: m.settingsKnowledgeChangedMost(),
                entries: (everyRule?.state === "ready" ? everyRule.rows : [])
                  .filter((row) => row.revision > 1)
                  .sort((a, b) => b.revision - a.revision)
                  .slice(0, 4)
                  .map(ruleEntry),
              },
            ],
          }
        : tab === "findings"
          ? {
              title: panel.knowledgePanelFindingCount({ count: own?.findings ?? 0 }),
              lines: (
                <>
                  {kept}
                  <div data-knowledge-overview-controls="">
                    <label className="fm-kb-field">
                      <span>{panel.knowledgePanelFilterShow()}</span>
                      <select
                        className="fm-kb-select"
                        value={place.filter}
                        data-knowledge-filter=""
                        onChange={(event) =>
                          patch({
                            filter: event.target.value as Filter,
                            pages: { ...place.pages, findings: 0 },
                          })
                        }
                      >
                        {(Object.keys(FILTER_WORDS) as Filter[]).map((name) => (
                          <option key={name} value={name}>
                            {FILTER_WORDS[name]()}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </>
              ),
            }
          : tab === "concepts"
            ? {
                title: panel.knowledgePanelConceptCount({ count: own?.concepts ?? 0 }),
                lines: kept,
              }
            : {
                title: panel.knowledgePanelTabGraph(),
                lines: kept,
                more:
                  graph?.state === "ready" ? (
                    <div data-knowledge-graph="">
                      <GraphView
                        graph={graph}
                        nodeConnections={graphConnections(
                          place.node === inspected ? entryRead : nodeRead,
                        )}
                        camera={camera}
                        onCamera={(next, settled) => {
                          setCamera(next);
                          if (settled) patch({ camera: next });
                        }}
                        selection={selection}
                        node={place.node}
                        onPick={(next, node, open, byKey) => {
                          pick(next, node, open);
                          if (!open) return;
                          fromGraph.current = true;
                          setLanding(byKey ? "inspector" : "quiet");
                        }}
                        nearby={place.nearby}
                        hops={place.hops}
                        onNearby={(nearby) => patch({ nearby })}
                        onHops={(hops) => patch({ hops })}
                        narrowed={query.length > 0}
                        say={() => {}}
                        drawingRef={drawing}
                      />
                    </div>
                  ) : null,
              };

  // -- what the message box sends ---------------------------------------------------
  const onScreen = ((): OpenItem | null => {
    if (editing)
      return editing.mode === "new"
        ? null
        : { id: `d:${editing.note.id}`, title: directionTitle(editing.note) };
    if (!detail) return { id: `tab:${tab}`, title: VIEW_WORDS[tab]() };
    const id = selectionItem(selection);
    const title =
      selection.kind === "direction"
        ? directionRead?.state === "ready"
          ? directionTitle(directionRead.direction)
          : null
        : entryRead?.state === "ready"
          ? entryRead.entry.title
          : null;
    return id === null || title === null ? null : { id, title };
  })();
  useReportOpenItem("knowledge", onScreen);

  return (
    <ListPage
      id="knowledge"
      title={m.panelSettingsKnowledge()}
      hooks={{
        "data-knowledge-settings": "",
        "data-knowledge-browser": "",
        "data-knowledge-scope": KEPT,
      }}
      root={page}
      groups={groups}
      empty={empty}
      find={{
        label: findWords,
        value: place.query,
        onChange: (value) =>
          patch({ query: value, pages: { concepts: 0, findings: 0, directions: 0 } }),
      }}
      action={
        tab === "directions" && canEdit
          ? { label: m.settingsKnowledgeNewRule(), icon: <PlusGlyph />, onPress: newRule }
          : undefined
      }
      views={
        <KnowledgeViews
          shown={tab}
          names={{
            directions: VIEW_WORDS.directions(),
            findings: VIEW_WORDS.findings(),
            concepts: VIEW_WORDS.concepts(),
            graph: VIEW_WORDS.graph(),
          }}
          counts={counts}
          room={width}
          onView={setView}
        />
      }
      status={unavailable}
      foot={
        paged && (
          <Pager
            page={paged.read.page}
            shown={paged.read.rows.length}
            total={paged.read.total}
            onPage={(next) => patch({ pages: { ...place.pages, [paged.key]: next } })}
            where="foot"
          />
        )
      }
      open={editing ? null : opened}
      onOpen={onOpen}
      entry={entry}
      overview={overview}
    />
  );
}

/** Upstream's inspectors read their own type and spacing from the browser's sheet. */
function Aside({ children }: { children: ReactNode }) {
  return (
    <aside
      className="fm-kb-aside"
      aria-label={panel.knowledgePanelInspector()}
      data-knowledge-aside=""
    >
      {children}
    </aside>
  );
}

/** Find reads after a short pause; the field shows every key at once. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 200);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

function graphConnections(read: PanelKnowledgeEntryRead | null) {
  return read?.state === "ready" && read.entry.kind === "concept" ? read.entry.connections : null;
}

/**
 * The question Ask about this starts the captain's next message with: what
 * is open, by its id and revision, so the message is about exactly that record.
 */
function askAbout(
  selection: Selection | null,
  direction: PanelKnowledgeDirectionRead | null,
  entry: PanelKnowledgeEntryRead | null,
): string | null {
  if (!selection) return null;
  if (selection.kind === "direction") {
    const note = direction?.state === "ready" ? direction.direction : null;
    return note ? askWords({ kind: "direction", text: directionTitle(note), id: note.id }) : null;
  }
  if (entry?.state !== "ready") return null;
  const shown = entry.entry;
  if (selection.kind === "connection") {
    if (selection.id.startsWith("claim:") && shown.relationship)
      return askWords({
        kind: "claim",
        sentence: `${shown.relationship.from.title} ${shown.relationship.predicate} ${shown.relationship.to.title}`,
        finding: shown.id,
        revision: shown.revision,
      });
    const link = shown.connections.find((connection) => connection.id === selection.id);
    return link ? askWords({ kind: "context", from: link.from, to: link.to }) : null;
  }
  return askWords({ kind: shown.kind, title: shown.title, id: shown.id, revision: shown.revision });
}

/** Every string a read holds, for the task keys in them. */
function wordsOf(read: unknown): string[] {
  const words: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === "string") words.push(value);
    else if (Array.isArray(value)) for (const one of value) walk(one);
    else if (value && typeof value === "object") for (const one of Object.values(value)) walk(one);
  };
  walk(read);
  return words;
}

function PlusGlyph() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
