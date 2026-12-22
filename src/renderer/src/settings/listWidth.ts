import { useCallback, useState } from "react";

/**
 * The width of the list on every list page of Settings (./ListPage.tsx) and
 * on Knowledge: one width for them all, kept in this window's storage.
 */

/** The list's width until the person drags its edge, in px. */
export const LIST_WIDTH_PX = 284;
/** The narrowest the list goes beside an open entry, in px. */
export const MIN_LIST_PX = 240;
/** The narrowest the open entry goes beside the list, in px. */
export const MIN_ENTRY_PX = 360;
/** How far one arrow key moves the edge between them, in px. */
export const LIST_WIDTH_STEP_PX = 16;
/** Narrower than this, a page shows its list or the open entry, never both. */
export const BOTH_SIDES_PX = 720;

export const LIST_WIDTH_KEY = "infinitary.listWidth";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function windowStorage(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The width shown for a wanted one in a page `pagePx` wide, so both sides stay readable. */
export function clampListWidth(wantedPx: number, pagePx: number): number {
  return Math.min(Math.max(MIN_LIST_PX, pagePx - MIN_ENTRY_PX), Math.max(MIN_LIST_PX, wantedPx));
}

/** `clampListWidth` for a grid column, for a page that does not measure itself. */
export const listWidthCss = (wantedPx: number) =>
  `clamp(${MIN_LIST_PX}px, ${wantedPx}px, calc(100% - ${MIN_ENTRY_PX}px))`;

/**
 * Where a key puts the edge: ← and → move it that way on the screen, Home and
 * End to its two limits, and Enter back to the first width, which is null. A
 * key that does nothing here answers undefined.
 */
export function stepListWidth(
  nowPx: number,
  key: string,
  pagePx: number,
  rtl: boolean,
): number | null | undefined {
  const step = rtl ? -LIST_WIDTH_STEP_PX : LIST_WIDTH_STEP_PX;
  switch (key) {
    case "ArrowRight":
      return clampListWidth(nowPx + step, pagePx);
    case "ArrowLeft":
      return clampListWidth(nowPx - step, pagePx);
    case "Home":
      return MIN_LIST_PX;
    case "End":
      return clampListWidth(Number.POSITIVE_INFINITY, pagePx);
    case "Enter":
      return null;
    default:
      return undefined;
  }
}

export function readListWidth(storage: Store | null = windowStorage()): number {
  try {
    const saved = Number(storage?.getItem(LIST_WIDTH_KEY));
    return Number.isFinite(saved) && saved >= MIN_LIST_PX ? saved : LIST_WIDTH_PX;
  } catch {
    return LIST_WIDTH_PX;
  }
}

/** Keeps the width the person set, or with null forgets it, so the first one stands. */
export function writeListWidth(px: number | null, storage: Store | null = windowStorage()): void {
  try {
    if (px === null) storage?.removeItem(LIST_WIDTH_KEY);
    else storage?.setItem(LIST_WIDTH_KEY, String(Math.round(px)));
  } catch {
    // Storage that is full or refused keeps the width until the page is left.
  }
}

/**
 * The width the person set, and what sets it. A narrow window shows less than
 * this (`clampListWidth`) without saving it, so widening gives it back.
 */
export function useListWidth(): {
  width: number;
  /** `keep` is false while a drag is under way. */
  setWidth: (px: number | null, keep: boolean) => void;
} {
  const [width, show] = useState(readListWidth);
  const setWidth = useCallback((px: number | null, keep: boolean) => {
    show(px ?? LIST_WIDTH_PX);
    if (keep) writeListWidth(px);
  }, []);
  return { width, setWidth };
}
