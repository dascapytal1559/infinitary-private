/**
 * The Settings → Knowledge list/inspector split (docs/knowledge.md,
 * "Settings → Knowledge"): defaults to a 3-9 ratio (25% list, 75% inspector),
 * clamps within readable pane minimums on drag or resize, and remembers the
 * captain's dragged share in this window's storage across visits and restarts.
 */

/** Default list share of the page width: 3 of 12 columns (25% list, 75% inspector). */
export const DEFAULT_KNOWLEDGE_LIST_SHARE = 3 / 12;

/** Narrowest readable width for the list pane while both columns show, in px. */
export const MIN_KNOWLEDGE_LIST_PX = 160;

/** Narrowest readable width for the inspector while both columns show, in px. */
export const MIN_KNOWLEDGE_INSPECTOR_PX = 280;

/** How far one arrow key moves the divider, matching `EDGE_KEY_STEP` on card edges. */
export const KNOWLEDGE_SPLIT_KEY_STEP_PX = 16;

export const KNOWLEDGE_SPLIT_STORAGE_KEY = "infinitary.knowledgeSplit";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function windowStorage(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Clamps a desired list width in px so neither pane becomes unreadable. */
export function clampKnowledgeListWidth(desiredPx: number, totalPx: number): number {
  if (!Number.isFinite(totalPx) || totalPx <= 0) return 0;
  const min = Math.min(MIN_KNOWLEDGE_LIST_PX, totalPx / 2);
  const max = Math.max(min, totalPx - MIN_KNOWLEDGE_INSPECTOR_PX);
  if (!Number.isFinite(desiredPx))
    return Math.min(max, Math.max(min, totalPx * DEFAULT_KNOWLEDGE_LIST_SHARE));
  return Math.min(max, Math.max(min, desiredPx));
}

/** Clamps a list share in (0, 1) against `totalPx`, preserving bounds on narrow windows. */
export function clampKnowledgeListShare(share: number, totalPx: number): number {
  if (!Number.isFinite(share)) return DEFAULT_KNOWLEDGE_LIST_SHARE;
  if (!Number.isFinite(totalPx) || totalPx <= 0) return Math.min(0.85, Math.max(0.15, share));
  return clampKnowledgeListWidth(share * totalPx, totalPx) / totalPx;
}

/** Formats a share in (0, 1) as a CSS percentage for `--kb-list-share`. */
export function knowledgeSplitCssValue(share: number): string {
  const bounded = Number.isFinite(share)
    ? Math.min(0.95, Math.max(0.05, share))
    : DEFAULT_KNOWLEDGE_LIST_SHARE;
  return `${(bounded * 100).toFixed(4)}%`;
}

/**
 * Resolves one keyboard press on the vertical split divider: ArrowLeft and
 * ArrowRight step the divider physically left/right (accounting for RTL),
 * Home and End jump to the list's minimum and maximum widths, and Enter
 * resets to the default 3-9 split.
 */
export function stepKnowledgeSplit(
  currentShare: number,
  key: string,
  totalPx: number,
  rtl: boolean,
): { share: number; reset: boolean } | null {
  if (key === "Enter") return { share: DEFAULT_KNOWLEDGE_LIST_SHARE, reset: true };
  if (!Number.isFinite(totalPx) || totalPx <= 0) return null;
  const currentPx = clampKnowledgeListWidth(currentShare * totalPx, totalPx);
  const dirSign = rtl ? -1 : 1;
  if (key === "ArrowRight") {
    const nextPx = clampKnowledgeListWidth(
      currentPx + dirSign * KNOWLEDGE_SPLIT_KEY_STEP_PX,
      totalPx,
    );
    return { share: nextPx / totalPx, reset: false };
  }
  if (key === "ArrowLeft") {
    const nextPx = clampKnowledgeListWidth(
      currentPx - dirSign * KNOWLEDGE_SPLIT_KEY_STEP_PX,
      totalPx,
    );
    return { share: nextPx / totalPx, reset: false };
  }
  if (key === "Home") {
    return { share: clampKnowledgeListWidth(0, totalPx) / totalPx, reset: false };
  }
  if (key === "End") {
    return { share: clampKnowledgeListWidth(totalPx, totalPx) / totalPx, reset: false };
  }
  return null;
}

/** Reads the captain's saved split share, or the 3-9 default when absent or unreadable. */
export function readKnowledgeSplit(storage: Store | null = windowStorage()): number {
  if (!storage) return DEFAULT_KNOWLEDGE_LIST_SHARE;
  try {
    const raw = storage.getItem(KNOWLEDGE_SPLIT_STORAGE_KEY);
    if (raw === null) return DEFAULT_KNOWLEDGE_LIST_SHARE;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0.05 || parsed >= 0.95) {
      return DEFAULT_KNOWLEDGE_LIST_SHARE;
    }
    return parsed;
  } catch {
    return DEFAULT_KNOWLEDGE_LIST_SHARE;
  }
}

/** Persists the captain's split share, or clears it on reset (null) so the default stands. */
export function writeKnowledgeSplit(
  share: number | null,
  storage: Store | null = windowStorage(),
): void {
  if (!storage) return;
  try {
    if (share === null) storage.removeItem(KNOWLEDGE_SPLIT_STORAGE_KEY);
    else if (Number.isFinite(share) && share > 0.05 && share < 0.95) {
      storage.setItem(KNOWLEDGE_SPLIT_STORAGE_KEY, String(Math.round(share * 10000) / 10000));
    }
  } catch {
    // Full or refused storage keeps the adjusted split for this session only.
  }
}
