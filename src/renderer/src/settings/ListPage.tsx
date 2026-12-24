import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { mainMessageRefusal } from "../app/composer";
import { useShellStore } from "../app/store";
import { Button, IconButton, Input } from "../design";
import { useOverflowTitle } from "../design/core/overflowTitle";
import { focusWithRing } from "../design/focus";
import { fittingWords } from "./fittingWords";
import { ListDivider } from "./ListDivider";
import { BOTH_SIDES_PX, clampListWidth, useListWidth } from "./listWidth";
import { rowStep } from "./panelsWords";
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
};

export type ListGroup = {
  id: string;
  name: string;
  entries: ListEntry[];
  /** The only group, named by what the page shows: its head is left out, and its name labels its rows. */
  bare?: boolean;
};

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
  const order = groups.flatMap((group) => group.entries.map((one) => one.id));
  const stop =
    [focused, open].find((one) => one !== null && order.includes(one)) ?? order[0] ?? null;

  const rowOf = (row: string) =>
    scroller.current?.querySelector<HTMLElement>(`[data-list-row="${CSS.escape(row)}"]`) ?? null;
  const goToRow = (row: string, focus: typeof focusWithRing) => {
    const to = rowOf(row);
    if (!to) return false;
    focus(to, { preventScroll: true });
    to.scrollIntoView({ block: "nearest" });
    return true;
  };

  // Where focus goes once an entry opened or closed under it has been drawn:
  // what had it may be gone, and a control that is gone leaves focus nowhere.
  const landing = useRef<{ row: string } | "back" | null>(null);
  useLayoutEffect(() => {
    const to = landing.current;
    landing.current = null;
    if (to === null) return;
    if (to === "back")
      page.current?.querySelector<HTMLElement>("[data-list-back]")?.focus({ preventScroll: true });
    // A press lands here as a key does, so the browser says whether a ring shows.
    else if (!goToRow(to.row, (row, options) => row.focus(options))) findField.current?.focus();
  });
  // The open entry's row is in sight as the page opens, and once its rows are read.
  const drawn = open !== null && showsList && order.includes(open);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the row is found by the open id once it is drawn
  useLayoutEffect(() => {
    if (drawn && open !== null) rowOf(open)?.scrollIntoView({ block: "nearest" });
  }, [drawn, open]);

  const openFrom = (row: string) => {
    if (narrow) landing.current = "back";
    onOpen(row);
  };
  const close = () => {
    if (open !== null) landing.current = { row: open };
    onOpen(null);
  };
  const onEscape = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.target === findField.current && find.value) find.onChange("");
    else if (opened) close();
    else return;
    event.preventDefault();
    // The window's own Escape (App.tsx) closes Settings whatever was prevented.
    event.stopPropagation();
  };
  const onRowKey = (event: KeyboardEvent, row: string) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = rowStep(event.key, order, row);
    if (next === null) return;
    event.preventDefault();
    goToRow(next, focusWithRing);
    if (!narrow) onOpen(next);
  };

  const row = (one: ListEntry, props: Omit<RowProps, "entry" | "lang" | "room">) => (
    <Row key={one.id} entry={one} lang={lang} room={narrow ? pageWidth : listWidth} {...props} />
  );
  const facts = overview && (
    <Overview
      overview={overview}
      row={(one) =>
        row(one, {
          onPick: () => {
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
          <div
            ref={scroller}
            data-list-scroll=""
            data-list-held={held ? "" : undefined}
            inert={held}
          >
            {groups.map((group) => (
              <Group key={group.id} group={group} lang={lang}>
                {group.entries.map((one) =>
                  row(one, {
                    listed: true,
                    open: !narrow && one.id === open,
                    tabIndex: one.id === stop ? 0 : -1,
                    onFocus: () => setFocused(one.id),
                    onKeyDown: (event) => onRowKey(event, one.id),
                    onPick: () => openFrom(one.id),
                  }),
                )}
              </Group>
            ))}
            {order.length === 0 && empty && (
              <p role="status" data-list-empty="">
                {empty}
              </p>
            )}
            {foot}
            {narrow && !find.value && facts}
          </div>
        </section>
      )}
      {!narrow && <ListDivider pageWidth={pageWidth} width={listWidth} onWidth={setWidth} />}
      {(!narrow || opened) && (
        <div data-list-entry="" data-list-held={held ? "" : undefined} inert={held}>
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
                {entry}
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
  tabIndex?: number;
  onPick: () => void;
  onFocus?: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
};

function Row({ entry, lang, room, listed, open, tabIndex, onPick, onFocus, onKeyDown }: RowProps) {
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
    </li>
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
