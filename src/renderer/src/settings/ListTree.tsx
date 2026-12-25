import { type CSSProperties, type KeyboardEvent, useRef, useState } from "react";
import { focusWithRing } from "../design/focus";
import { rowStep } from "./panelsWords";

/**
 * The rows a list page unfolds under an entry's row: files and folders, or
 * whatever else a page nests (design skill components/core/ListPage.prompt.md,
 * "Rows under a row"). `ListPage` draws them in its list, where they share its
 * one Tab stop, and on the open entry where there is room for one side only.
 */

/** A row under an entry: one that holds `rows` is a folder. */
export type ListNode = { id: string; name: string; rows?: ListNode[] };

export type ListBranch = {
  /** Whether the list shows the rows under the entry's row. */
  unfolded: boolean;
  /** Names the rows, and heads them on the open entry. */
  label: string;
  /** Null until they are read. */
  rows: ListNode[] | null;
  /** Said in the rows' place, such as a read that failed or nothing to list. */
  note: string | null;
  foldLabel: string;
  unfoldLabel: string;
};

/** A row the arrows can reach, by the key its Tab stop and focus go by. */
export type Walked = {
  key: string;
  entry: string;
  /** Absent on the entry's own row. */
  node?: ListNode;
  /** The key of the row it stands under, absent on a top one. */
  parent?: string;
  /** Whether it shows the rows under it; absent on a row that has none. */
  unfolded?: boolean;
};

/** An entry's key is its id; NUL is in no id and no file name, so a row under it never meets one. */
export const nodeKey = (entry: string, node: string) => `${entry}\u0000${node}`;

/** The rows in sight under an entry, in the order they stand. */
export function walkNodes(
  entry: string,
  nodes: readonly ListNode[],
  shut: ReadonlySet<string>,
  parent?: string,
): Walked[] {
  return nodes.flatMap((node) => {
    const key = nodeKey(entry, node.id);
    const unfolded = node.rows ? !shut.has(key) : undefined;
    return [
      {
        key,
        entry,
        node,
        ...(parent === undefined ? {} : { parent }),
        ...(unfolded === undefined ? {} : { unfolded }),
      },
      ...(node.rows && unfolded ? walkNodes(entry, node.rows, shut, key) : []),
    ];
  });
}

export type Step = { to: string } | { fold: Walked; unfolded: boolean } | null;

/**
 * What a plain key does on the row at `at`: ↑, ↓, Home and End move, → unfolds
 * or steps in, ← folds or goes to the row it stands under, the two swapped
 * where the page reads right to left.
 */
export function treeStep(event: KeyboardEvent, walk: readonly Walked[], at: string): Step {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
  const inward = rtl ? "ArrowLeft" : "ArrowRight";
  const outward = rtl ? "ArrowRight" : "ArrowLeft";
  const row = walk.find((one) => one.key === at);
  if (row && event.key === inward) {
    if (row.unfolded === false) return { fold: row, unfolded: true };
    const first = walk[walk.indexOf(row) + 1];
    return row.unfolded && first && (row.node ? first.parent === at : first.entry === row.entry)
      ? { to: first.key }
      : null;
  }
  if (row && event.key === outward) {
    if (row.unfolded) return { fold: row, unfolded: false };
    // A top row's parent is its entry's row, where the walk holds one.
    const up = row.parent ?? (row.node ? row.entry : undefined);
    return up !== undefined && walk.some((one) => one.key === up) ? { to: up } : null;
  }
  const to = rowStep(
    event.key,
    walk.map((one) => one.key),
    at,
  );
  return to === null ? null : { to };
}

export type TreeRows = {
  entry: string;
  shut: ReadonlySet<string>;
  /** The row the Tab key lands on. */
  stop: string | null;
  /** The row whose page is shown. */
  current: string | null;
  onPick: (key: string, node: ListNode) => void;
  onFocus: (key: string) => void;
  onKeyDown: (event: KeyboardEvent, key: string) => void;
};

export function TreeList({
  nodes,
  label,
  depth = 0,
  ...rows
}: TreeRows & { nodes: readonly ListNode[]; label?: string; depth?: number }) {
  return (
    <ul aria-label={label} data-list-tree={depth === 0 ? "" : undefined}>
      {nodes.map((node) => {
        const key = nodeKey(rows.entry, node.id);
        const unfolded = node.rows ? !rows.shut.has(key) : undefined;
        return (
          <li key={node.id}>
            <button
              type="button"
              data-list-child={node.id}
              data-list-of={rows.entry}
              aria-expanded={unfolded}
              aria-current={rows.current === key ? "true" : undefined}
              tabIndex={rows.stop === key ? 0 : -1}
              title={node.name}
              style={{ "--depth": depth } as CSSProperties}
              onClick={() => rows.onPick(key, node)}
              onFocus={() => rows.onFocus(key)}
              onKeyDown={(event) => rows.onKeyDown(event, key)}
            >
              <span data-list-turn="" aria-hidden="true">
                {node.rows && <FolderGlyph />}
              </span>
              <span data-list-name="" dir="auto">
                {node.name}
              </span>
            </button>
            {node.rows && unfolded && <TreeList {...rows} nodes={node.rows} depth={depth + 1} />}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Rows of a folder that stands under no entry, with their own Tab stop: ↑, ↓,
 * Home and End only move, and Enter or a press opens a file.
 */
export function FolderTree({
  nodes,
  label,
  current,
  onPick,
}: {
  nodes: readonly ListNode[];
  label: string;
  /** The id of the file that is shown. */
  current: string | null;
  onPick: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [shut, setShut] = useState<ReadonlySet<string>>(() => new Set());
  const [focused, setFocused] = useState<string | null>(null);
  const walk = walkNodes("", nodes, shut);
  const toggle = (key: string, unfolded: boolean) =>
    setShut((was) => {
      const next = new Set(was);
      if (unfolded) next.delete(key);
      else next.add(key);
      return next;
    });
  return (
    <div ref={box} data-list-own-tree="">
      <TreeList
        entry=""
        nodes={nodes}
        label={label}
        shut={shut}
        stop={walk.some((row) => row.key === focused) ? focused : (walk[0]?.key ?? null)}
        current={current === null ? null : nodeKey("", current)}
        onFocus={setFocused}
        onPick={(key, node) => {
          if (node.rows) toggle(key, shut.has(key));
          else onPick(node.id);
        }}
        onKeyDown={(event, at) => {
          const step = treeStep(event, walk, at);
          if (step === null) return;
          event.preventDefault();
          if ("fold" in step) return toggle(step.fold.key, step.unfolded);
          const node = walk.find((row) => row.key === step.to)?.node;
          const to = node
            ? box.current?.querySelector<HTMLElement>(`[data-list-child="${CSS.escape(node.id)}"]`)
            : null;
          if (to) focusWithRing(to);
        }}
      />
    </div>
  );
}

function FolderGlyph() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}
