import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import {
  type CSSProperties,
  createContext,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { mainMessageRefusal } from "../app/composer";
import { useShellStore } from "../app/store";
import { Button, IconButton, Input, PanelExpandChevron } from "../design";
import { useOverflowTitle } from "../design/core/overflowTitle";
import { focusWithRing } from "../design/focus";
import { fittingWords } from "./fittingWords";
import { ListDivider } from "./ListDivider";
import {
  type ListBranch,
  type ListNode,
  nodeKey,
  TreeList,
  type TreeRows,
  treeStep,
  type Walked,
  walkNodes,
} from "./ListTree";
import { BOTH_SIDES_PX, clampListWidth, useListWidth } from "./listWidth";
import "./listPage.css";

/**
 * The list page Settings' registries share (docs/renderer.md, "List pages";
 * design skill components/core/ListPage.prompt.md): the list on one side, the
 * open entry on the other, or with nothing open an overview, each scrolling
 * on its own. Too narrow for both, the open entry takes the list's place.
 */

/** Working now, waiting or off, switched off by hand, or one to look at. */
export type ListMark = "on" | "off" | "look";

export type ListEntry = {
  id: string;
  name: string;
  mark?: ListMark;
  /**
   * The second line, in wordings from the longest: the row shows the first
   * that fits, so only the last is ever cut. A page gives all its rows one,
   * or none.
   */
  line?: { wordings: string[]; look?: boolean };
  /** A mark at the row's end, which `description` puts into words. */
  end?: ReactNode;
  /** Kept as a record: its name is quiet. */
  quiet?: boolean;
  description?: string;
  /** A page's own names for the entry's row in the list, which its journeys find it by. */
  attributes?: Record<`data-${string}`, string>;
  /** Rows that unfold under the entry's row, on a page that has a `tree`. */
  branch?: ListBranch | undefined;
};

export type ListGroup = {
  id: string;
  name: string;
  entries: ListEntry[];
  /** The only group, named by what the page shows: its head is left out, and its name labels its rows. */
  bare?: boolean;
};

/** What a page does for the rows under its entries' rows. */
export type ListTreeActions = {
  /** The row under the open entry whose page stands in the entry's place. */
  shown: string | null;
  onShow: (entry: string, row: string | null) => void;
  onUnfold: (entry: string, unfolded: boolean) => void;
};

/** The open entry's rows, for a page with one side, which shows them on the entry. */
type EntryRows = TreeRows & { branch: ListBranch };

const EntryRowsContext = createContext<EntryRows | null>(null);
const CloseShownContext = createContext<() => void>(() => {});

/** Closes the row shown in the entry's place, and lands on that row. */
export const useCloseShown = () => useContext(CloseShownContext);

export type ListOverview = {
  title: string;
  lines?: ReactNode;
  /** Entries worth opening first, under a heading. */
  sections?: { title: string; entries: ListEntry[] }[];
  /** Whatever else the page knows as a whole. */
  more?: ReactNode;
};

/** The entry each page was left on, while the app runs (docs/renderer.md, "List pages"). */
const left = new Map<string, string>();

/** The arrival item that names no entry: the page shows its overview, whatever it was left on. */
const OVERVIEW = "";

/**
 * Opens a list page's overview on its next draw, closing the entry it was
 * left on, for a command whose control only the overview holds.
 */
export function openListOverview(section: string): void {
  useShellStore.setState({ settingsItem: { section, item: OVERVIEW } });
}

/**
 * The entry open on a page: the one it was left on, or the one a card, a
 * panel or the first mate opened Settings at. The overview's arrival also
 * empties Find through `setFind`, since a page under 720 px draws its
 * overview only while Find is empty.
 */
export function useOpenEntry(
  section: string,
  setFind?: (value: string) => void,
): [open: string | null, setOpen: (id: string | null) => void] {
  const [open, show] = useState<string | null>(() => left.get(section) ?? null);
  const setOpen = useCallback(
    (id: string | null) => {
      if (id === null) left.delete(section);
      else left.set(section, id);
      show(id);
    },
    [section],
  );
  const arrival = useShellStore((s) =>
    s.settingsItem?.section === section ? s.settingsItem.item : null,
  );
  useEffect(() => {
    if (arrival === null) return;
    useShellStore.getState().clearSettingsItem();
    if (arrival !== OVERVIEW) setOpen(arrival);
    else {
      setOpen(null);
      setFind?.("");
    }
  }, [arrival, setOpen, setFind]);
  return [open, setOpen];
}

export function ListPage({
  id,
  title,
  lang,
  groups,
  empty,
  find,
  action,
  views,
  status,
  foot,
  hooks,
  root,
  held = false,
  open,
  onOpen,
  entry,
  overview,
  tree,
}: {
  /** The section's own id. */
  id: string;
  /** The section's name, which Back carries. */
  title: string;
  /** The language the entries are written in, when it is not the window's. */
  lang?: string;
  groups: ListGroup[];
  /** What stands in the list's place while it holds nothing. */
  empty?: string | undefined;
  find: { label: string; value: string; onChange: (value: string) => void };
  /** The one icon beside Find. */
  action?: {
    label: string;
    /** What it is doing, read on rest in place of its label. */
    note?: string | undefined;
    icon: ReactNode;
    busy?: boolean;
    onPress: () => void;
    attributes?: Record<`data-${string}`, string>;
  };
  /** One row under Find that chooses which kind of entry the list holds. */
  views?: ReactNode;
  /** A line under Find, such as a read that failed. */
  status?: ReactNode;
  /** Under the list's last row, such as the controls that turn its page. */
  foot?: ReactNode;
  /** The page's own names for the element that holds both sides. */
  hooks?: { [name: `data-${string}`]: string };
  /** The page's own hold on that element, to find its parts in. */
  root?: RefObject<HTMLDivElement | null>;
  /** An answer the person asked for is on its way: the page stays, faint, and takes no press. */
  held?: boolean;
  open: string | null;
  onOpen: (id: string | null) => void;
  /** The open entry, drawn with `EntryHead`; null while none is. */
  entry: ReactNode | null;
  /** Null while there is nothing to say yet. */
  overview: ListOverview | null;
  /** Given by a page whose entries have a `branch`. */
  tree?: ListTreeActions;
}) {
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (root) root.current = page.current;
  });
  const scroller = useRef<HTMLDivElement>(null);
  const findField = useRef<HTMLInputElement>(null);
  const [pageWidth, setPageWidth] = useState(0);
  const { width, setWidth } = useListWidth();
  const [focused, setFocused] = useState<string | null>(null);
  // The folders folded away, kept while the page is shown.
  const [shut, setShut] = useState<ReadonlySet<string>>(() => new Set());

  useLayoutEffect(() => {
    const box = page.current;
    if (!box) return;
    setPageWidth(box.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    // The grid can end on a half pixel. Rounding its room up takes that half
    // pixel out of the open entry when the list is at its widest.
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setPageWidth(entry.contentRect.width);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const narrow = pageWidth > 0 && pageWidth < BOTH_SIDES_PX;
  const opened = entry !== null;
  const showsList = !narrow || !opened;
  const listWidth = clampListWidth(width, pageWidth);
  const entries = groups.flatMap((group) => group.entries);
  const order = entries.map((one) => one.id);
  const walk: Walked[] = entries.flatMap(({ id: entry, branch }) => {
    if (!branch || narrow) return [{ key: entry, entry }];
    return [
      { key: entry, entry, unfolded: branch.unfolded },
      ...(branch.unfolded && branch.rows ? walkNodes(entry, branch.rows, shut) : []),
    ];
  });
  const shown = tree && open !== null ? tree.shown : null;
  const current = open !== null && shown !== null ? nodeKey(open, shown) : null;
  const stop =
    [focused, current, open].find((one) => walk.some((row) => row.key === one)) ??
    walk[0]?.key ??
    null;
  // A shown row that is folded away leaves its entry's row lit in its place.
  const lit = current !== null && walk.some((row) => row.key === current) ? current : open;

  const rowOf = (key: string) => {
    const [entry = "", node] = key.split("\u0000");
    return node === undefined
      ? (scroller.current?.querySelector<HTMLElement>(`[data-list-row="${CSS.escape(entry)}"]`) ??
          null)
      : (page.current?.querySelector<HTMLElement>(
          `[data-list-of="${CSS.escape(entry)}"][data-list-child="${CSS.escape(node)}"]`,
        ) ?? null);
  };
  const goToRow = (row: string, focus: typeof focusWithRing) => {
    const to = rowOf(row);
    if (!to) return false;
    focus(to, { preventScroll: true });
    to.scrollIntoView({ block: "nearest" });
    return true;
  };

  // Where focus goes once an entry opened or closed under it has been drawn:
  // what had it may be gone, and a control that is gone leaves focus nowhere.
  const landing = useRef<{ row: string; else?: string } | "back" | null>(null);
  useLayoutEffect(() => {
    const to = landing.current;
    landing.current = null;
    if (to === null) return;
    if (to === "back")
      page.current?.querySelector<HTMLElement>("[data-list-back]")?.focus({ preventScroll: true });
    // A press lands here as a key does, so the browser says whether a ring shows.
    else if (
      !goToRow(to.row, (row, options) => row.focus(options)) &&
      !(to.else && goToRow(to.else, (row, options) => row.focus(options)))
    )
      findField.current?.focus();
  });
  // The open entry's row, or the one shown under it, is in sight as the page
  // opens, and once its rows are read.
  const drawn = open !== null && showsList && order.includes(open);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the row is found by its key once it is drawn
  useLayoutEffect(() => {
    if (drawn && lit !== null) rowOf(lit)?.scrollIntoView({ block: "nearest" });
  }, [drawn, lit]);
  // What takes the entry's place under the same entry is read from its top.
  const side = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new shown row is a new page
  useLayoutEffect(() => {
    if (side.current) side.current.scrollTop = 0;
  }, [shown]);

  // A row the person pressed stays where it was on the screen when rows above
  // it fold. Where the list cannot scroll that far, blank room is added at
  // that end until it is scrolled out of sight.
  const pressed = useRef<{ key: string; top: number } | null>(null);
  const above = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  const offset = (row: HTMLElement) =>
    row.getBoundingClientRect().top - (scroller.current?.getBoundingClientRect().top ?? 0);
  const keep = (key: string) => {
    const row = rowOf(key);
    if (row && scroller.current?.contains(row)) pressed.current = { key, top: offset(row) };
  };
  const roomOf = (box: RefObject<HTMLDivElement | null>) => box.current?.offsetHeight ?? 0;
  const setRoom = (box: RefObject<HTMLDivElement | null>, px: number) => {
    if (box.current) box.current.style.height = `${Math.max(0, px)}px`;
  };
  useLayoutEffect(() => {
    const kept = pressed.current;
    pressed.current = null;
    const list = scroller.current;
    const row = kept && rowOf(kept.key);
    if (!kept || !list || !row) return;
    const moved = offset(row) - kept.top;
    if (Math.abs(moved) < 0.5) return;
    const want = list.scrollTop + moved;
    if (want < 0) setRoom(above, roomOf(above) - want);
    const short = want - (list.scrollHeight - list.clientHeight);
    if (short > 0) setRoom(below, roomOf(below) + short);
    list.scrollTop = Math.max(0, want);
  });
  const dropRoom = () => {
    const list = scroller.current;
    if (!list) return;
    const top = roomOf(above);
    if (top > 0 && list.scrollTop >= top) {
      const at = list.scrollTop - top;
      setRoom(above, 0);
      list.scrollTop = at;
    }
    const bottom = roomOf(below);
    if (bottom > 0 && list.scrollTop + list.clientHeight <= list.scrollHeight - bottom)
      setRoom(below, 0);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new Find lists other rows
  useLayoutEffect(() => {
    setRoom(above, 0);
    setRoom(below, 0);
  }, [find.value]);

  const fold = (row: Walked, unfolded: boolean) => {
    keep(row.key);
    if (!row.node) tree?.onUnfold(row.entry, unfolded);
    else
      setShut((was) => {
        const next = new Set(was);
        if (unfolded) next.delete(row.key);
        else next.add(row.key);
        return next;
      });
  };
  const openFrom = (row: string) => {
    if (narrow) landing.current = "back";
    onOpen(row);
  };
  const close = () => {
    if (open !== null) landing.current = { row: open };
    onOpen(null);
  };
  const closeShown = () => {
    if (open === null || shown === null) return;
    landing.current = { row: nodeKey(open, shown), else: open };
    tree?.onShow(open, null);
  };
  const onEscape = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.target === findField.current && find.value) find.onChange("");
    else if (opened && shown !== null) closeShown();
    else if (opened) close();
    else return;
    event.preventDefault();
    // The window's own Escape (App.tsx) closes Settings whatever was prevented.
    event.stopPropagation();
  };
  // Takes a key's step among `rows`; with both sides in sight a step opens what it lands on.
  const onTreeKey = (event: KeyboardEvent, rows: readonly Walked[], key: string) => {
    const step = treeStep(event, rows, key);
    if (step === null) return;
    event.preventDefault();
    if ("fold" in step) return fold(step.fold, step.unfolded);
    goToRow(step.to, focusWithRing);
    const to = rows.find((one) => one.key === step.to);
    if (narrow || !to) return;
    if (!to.node) onOpen(to.entry);
    else if (!to.node.rows) tree?.onShow(to.entry, to.node.id);
  };
  const pick = (entry: string, key: string, node: ListNode) => {
    if (node.rows) fold({ key, entry, node }, shut.has(key));
    else {
      if (narrow) landing.current = "back";
      else keep(key);
      tree?.onShow(entry, node.id);
    }
  };
  const treeRows = (entry: string, rows: readonly Walked[], at: string | null): TreeRows => ({
    entry,
    shut,
    stop: at,
    current: narrow ? null : lit,
    onPick: (key, node) => pick(entry, key, node),
    onFocus: setFocused,
    onKeyDown: (event, key) => onTreeKey(event, rows, key),
  });

  const branch = entries.find((one) => one.id === open)?.branch;
  let entryRows: EntryRows | null = null;
  if (narrow && open !== null && branch) {
    const rows = walkNodes(open, branch.rows ?? [], shut);
    const at = rows.some((one) => one.key === focused) ? focused : (rows[0]?.key ?? null);
    entryRows = { branch, ...treeRows(open, rows, at) };
  }

  const row = (one: ListEntry, props: Omit<RowProps, "entry" | "lang" | "room">) => (
    <Row key={one.id} entry={one} lang={lang} room={narrow ? pageWidth : listWidth} {...props} />
  );
  const facts = overview && (
    <Overview
      overview={overview}
      row={(one) =>
        row(one, {
          onPick: () => {
            if (!narrow && one.branch) tree?.onUnfold(one.id, true);
            if (!narrow) landing.current = { row: one.id };
            openFrom(one.id);
          },
        })
      }
    />
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape goes from whatever inside has focus to the page
    <div
      {...hooks}
      ref={page}
      data-list-page={id}
      data-narrow={narrow ? "" : undefined}
      aria-busy={held || undefined}
      style={{ "--list-width": `${listWidth}px` } as CSSProperties}
      onKeyDown={onEscape}
    >
      {showsList && (
        <section data-list-pane="" aria-label={title}>
          <div data-list-head="">
            <Input
              ref={findField}
              type="search"
              aria-label={find.label}
              placeholder={find.label}
              autoComplete="off"
              spellCheck={false}
              data-list-find=""
              value={find.value}
              onChange={(event) => find.onChange(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" || stop === null) return;
                event.preventDefault();
                goToRow(stop, focusWithRing);
              }}
              style={{ height: 32, borderRadius: 8, padding: "0 7px" }}
            />
            {action && (
              <span data-list-action="" data-busy={action.busy ? "" : undefined}>
                <IconButton
                  label={action.label}
                  restWords={action.note}
                  size={28}
                  aria-busy={action.busy}
                  onClick={action.onPress}
                  {...action.attributes}
                  style={{ borderRadius: 8 }}
                >
                  {action.icon}
                </IconButton>
              </span>
            )}
          </div>
          {views}
          <div role="status" data-list-status="">
            {status}
          </div>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: a scroll only gives blank room back */}
          <div
            ref={scroller}
            data-list-scroll=""
            data-list-branches={tree && !narrow ? "" : undefined}
            data-list-held={held ? "" : undefined}
            inert={held}
            onScroll={tree ? dropRoom : undefined}
          >
            {tree && <div ref={above} aria-hidden="true" />}
            {groups.map((group) => (
              <Group key={group.id} group={group} lang={lang}>
                {group.entries.map((one) => {
                  const under = narrow ? undefined : one.branch;
                  return row(one, {
                    listed: true,
                    open: !narrow && one.id === lit,
                    within: !narrow && one.id === open && lit !== open,
                    tabIndex: one.id === stop ? 0 : -1,
                    onFocus: () => setFocused(one.id),
                    onKeyDown: (event) => onTreeKey(event, walk, one.id),
                    onPick: () => {
                      if (under) {
                        keep(one.id);
                        tree?.onUnfold(one.id, true);
                      }
                      openFrom(one.id);
                    },
                    ...(under
                      ? {
                          branch: under,
                          rows: treeRows(one.id, walk, stop),
                          onFold: () => fold({ key: one.id, entry: one.id }, !under.unfolded),
                        }
                      : {}),
                  });
                })}
              </Group>
            ))}
            {order.length === 0 && empty && (
              <p role="status" data-list-empty="">
                {empty}
              </p>
            )}
            {foot}
            {narrow && !find.value && facts}
            {tree && <div ref={below} aria-hidden="true" />}
          </div>
        </section>
      )}
      {!narrow && <ListDivider pageWidth={pageWidth} width={listWidth} onWidth={setWidth} />}
      {(!narrow || opened) && (
        <div ref={side} data-list-entry="" data-list-held={held ? "" : undefined} inert={held}>
          <div data-list-entry-body="">
            {opened ? (
              <Fragment key={open}>
                {narrow && (
                  <Button
                    variant="ghost"
                    size="sm"
                    data-list-back=""
                    onClick={close}
                    style={{
                      marginInlineStart: "calc(-1 * var(--space-3))",
                      marginBottom: "var(--space-2)",
                    }}
                  >
                    <BackGlyph />
                    {title}
                  </Button>
                )}
                <CloseShownContext value={closeShown}>
                  <EntryRowsContext value={entryRows}>{entry}</EntryRowsContext>
                </CloseShownContext>
              </Fragment>
            ) : (
              facts
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Group({
  group,
  lang,
  children,
}: {
  group: ListGroup;
  lang: string | undefined;
  children: ReactNode;
}) {
  const label = useId();
  if (group.bare)
    return (
      <div data-list-group={group.id}>
        <ul aria-label={group.name}>{children}</ul>
      </div>
    );
  return (
    <div data-list-group={group.id}>
      <div data-list-group-head="">
        <span id={label} lang={lang}>
          {group.name}
        </span>
        <span data-list-count="">{formatNumber(group.entries.length)}</span>
      </div>
      <ul aria-labelledby={label}>{children}</ul>
    </div>
  );
}

type RowProps = {
  entry: ListEntry;
  lang: string | undefined;
  /** How wide the list is, so a line is fitted again when that changes. */
  room: number;
  /** In the list, not the overview: only there the row carries its page's own names. */
  listed?: boolean;
  open?: boolean;
  /** A row under it is the one shown. */
  within?: boolean;
  branch?: ListBranch;
  rows?: TreeRows;
  onFold?: () => void;
  tabIndex?: number;
  onPick: () => void;
  onFocus?: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
};

function Row({
  entry,
  lang,
  room,
  listed,
  open,
  within,
  branch,
  rows,
  onFold,
  tabIndex,
  onPick,
  onFocus,
  onKeyDown,
}: RowProps) {
  const ids = useId();
  const name = useOverflowTitle(entry.name);
  const whole = entry.line?.wordings[0];
  const said = [whole, entry.description].filter(Boolean).join(" · ");
  return (
    <li {...(listed ? entry.attributes : {})}>
      <button
        type="button"
        data-list-row={entry.id}
        data-quiet={entry.quiet ? "" : undefined}
        aria-labelledby={ids}
        aria-description={said || undefined}
        aria-current={open ? "true" : undefined}
        aria-expanded={branch?.unfolded}
        data-within={within ? "" : undefined}
        tabIndex={tabIndex}
        onClick={onPick}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
      >
        {entry.mark && <Mark mark={entry.mark} />}
        <span data-list-words="">
          <span ref={name.ref} id={ids} data-list-name="" lang={lang} dir="auto" title={name.title}>
            {entry.name}
          </span>
          {entry.line && <Line {...entry.line} room={room} />}
        </span>
        {entry.end && (
          <span data-list-end="" aria-hidden="true">
            {entry.end}
          </span>
        )}
      </button>
      {branch && (
        <button
          type="button"
          data-list-fold=""
          data-busy={branch.unfolded && !branch.rows && !branch.note ? "" : undefined}
          aria-label={branch.unfolded ? branch.foldLabel : branch.unfoldLabel}
          aria-expanded={branch.unfolded}
          tabIndex={-1}
          // Focus stays on the row it was on, where the keys walk from.
          onMouseDown={(event) => event.preventDefault()}
          onClick={onFold}
        >
          <PanelExpandChevron collapsed={!branch.unfolded} />
        </button>
      )}
      {branch?.unfolded && rows && <Branch branch={branch} rows={rows} />}
    </li>
  );
}

function Branch({ branch, rows }: { branch: ListBranch; rows: TreeRows }) {
  return (
    <>
      {branch.rows && branch.rows.length > 0 && (
        <TreeList {...rows} nodes={branch.rows} label={branch.label} />
      )}
      {branch.note && (
        <p role="status" data-list-note="">
          {branch.note}
        </p>
      )}
    </>
  );
}

/**
 * The open entry's rows on the entry itself, under their label, where the page
 * has one side; with both sides in sight the list holds them, and this draws
 * nothing.
 */
export function EntryTree() {
  const rows = useContext(EntryRowsContext);
  if (!rows) return null;
  const { branch, ...tree } = rows;
  return (
    <section data-list-entry-tree="" aria-label={branch.label}>
      <h3>{branch.label}</h3>
      <Branch branch={branch} rows={tree} />
    </section>
  );
}

/** The state beside a name, which the words beside or under it always say too. */
export function Mark({ mark }: { mark: ListMark }) {
  return <span data-list-mark={mark} aria-hidden="true" />;
}

/** A row's second line, in the longest of its wordings that fits. */
function Line({ wordings, look, room }: { wordings: string[]; look?: boolean; room: number }) {
  const line = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(wordings[0] ?? "");
  const [fonts, setFonts] = useState(0);
  useEffect(() => {
    const loaded = () => setFonts((count) => count + 1);
    document.fonts?.addEventListener("loadingdone", loaded);
    return () => document.fonts?.removeEventListener("loadingdone", loaded);
  }, []);
  const texts = wordings.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list's width and a loaded font change what fits
  useLayoutEffect(() => {
    if (line.current) setShown(fittingWords(line.current, texts.split("\n")));
  }, [texts, room, fonts]);
  const { ref: fitRef, title: cut } = useOverflowTitle(shown);
  const ref = useCallback(
    (node: HTMLSpanElement | null) => {
      line.current = node;
      fitRef(node);
    },
    [fitRef],
  );
  return (
    <span
      ref={ref}
      data-list-line={look ? "look" : ""}
      dir="auto"
      title={shown === wordings[0] ? cut : wordings[0]}
    >
      {shown}
    </span>
  );
}

function Overview({
  overview,
  row,
}: {
  overview: ListOverview;
  row: (entry: ListEntry) => ReactNode;
}) {
  return (
    <div data-list-overview="">
      <h2>{overview.title}</h2>
      {overview.lines}
      {overview.sections?.map(
        (section) =>
          section.entries.length > 0 && (
            <div key={section.title} data-list-overview-group="">
              <h3>{section.title}</h3>
              <ul aria-label={section.title}>{section.entries.map(row)}</ul>
            </div>
          ),
      )}
      {overview.more}
    </div>
  );
}

/** An open entry's title over its state, with its actions at the end of the line. */
export function EntryHead({
  name,
  lang,
  state,
  actions,
}: {
  name: string;
  lang?: string;
  state?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div data-entry-head="">
      <div>
        <h2 lang={lang} dir="auto">
          {name}
        </h2>
        {state && <div data-entry-state="">{state}</div>}
      </div>
      {actions && <div data-entry-actions="">{actions}</div>}
    </div>
  );
}

/** What is known of an entry, a term beside each: a fact with nothing to say is left out. */
export function EntryFacts({
  facts,
}: {
  facts: [term: string, value: ReactNode, mono?: "mono"][];
}) {
  return (
    <dl data-entry-facts="">
      {facts.map(
        ([term, value, mono]) =>
          value && (
            <Fragment key={term}>
              <dt>{term}</dt>
              <dd data-mono={mono ? "" : undefined}>{value}</dd>
            </Fragment>
          ),
      )}
    </dl>
  );
}

/** Starts the person's message with the entry's name; they say the rest and send it. */
export function AskAboutThis({ name }: { name: string }) {
  const refusal = useShellStore(mainMessageRefusal);
  return (
    <Button
      variant="ghost"
      size="sm"
      data-entry-ask=""
      off={refusal !== null}
      note={refusal ?? undefined}
      onClick={() => {
        const shell = useShellStore.getState();
        shell.focusMainMessage();
        shell.beginDraft(m.settingsProgramsAbout({ name }));
      }}
    >
      {m.settingsListAskAboutThis()}
    </Button>
  );
}

function BackGlyph() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m15 6-6 6 6 6" />
    </svg>
  );
}
