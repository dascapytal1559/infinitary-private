import { formatNumber } from "@shared/i18n/format";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import * as panel from "../../../panels/knowledge/messages.generated";
import type { Tab } from "../../../panels/knowledge/place";
import { focusWithRing } from "../design/focus";

/**
 * Settings → Knowledge's one row under Find (docs/knowledge.md, "Settings →
 * Knowledge"): Rules, Findings, Concepts and Graph, each with how many it
 * holds. The counts go before a word is cut, then the row wraps.
 */

export const VIEWS: readonly Tab[] = ["directions", "findings", "concepts", "graph"];

type Fit = "counts" | "words" | "wrap";

export function KnowledgeViews({
  shown,
  names,
  counts,
  room,
  onView,
}: {
  shown: Tab;
  names: Readonly<Record<Tab, string>>;
  /** A view left out has no count, as the graph has none. */
  counts: Partial<Record<Tab, number>>;
  /** How wide the list is, so the row is fitted again when that changes. */
  room: number;
  onView: (view: Tab) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [fonts, setFonts] = useState(0);
  useEffect(() => {
    const loaded = () => setFonts((count) => count + 1);
    document.fonts?.addEventListener("loadingdone", loaded);
    return () => document.fonts?.removeEventListener("loadingdone", loaded);
  }, []);
  // The room, the words and a loaded font change what fits, so each starts the tries again.
  const key = [room, fonts, ...VIEWS.map((view) => `${names[view]} ${counts[view] ?? ""}`)].join(
    "|",
  );
  const [tried, setTried] = useState<{ key: string; fit: Fit }>({ key, fit: "counts" });
  const fit = tried.key === key ? tried.fit : "counts";
  // Each try is measured before the screen draws, so only the one that fits is seen.
  useLayoutEffect(() => {
    const element = row.current;
    if (!element || fit === "wrap" || element.scrollWidth <= element.clientWidth) return;
    setTried({ key, fit: fit === "counts" ? "words" : "wrap" });
  }, [key, fit]);

  const onKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const at = VIEWS.indexOf(shown);
    const next =
      event.key === "ArrowRight"
        ? VIEWS[(at + 1) % VIEWS.length]
        : event.key === "ArrowLeft"
          ? VIEWS[(at + VIEWS.length - 1) % VIEWS.length]
          : event.key === "Home"
            ? VIEWS[0]
            : event.key === "End"
              ? VIEWS[VIEWS.length - 1]
              : undefined;
    if (!next || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    onView(next);
    const button = row.current?.querySelector<HTMLElement>(`[data-knowledge-tab="${next}"]`);
    if (button) focusWithRing(button);
  };

  return (
    <div
      ref={row}
      role="tablist"
      aria-label={panel.knowledgePanelViews()}
      data-knowledge-views={fit}
    >
      {VIEWS.map((view) => {
        const count = counts[view];
        return (
          <button
            key={view}
            type="button"
            role="tab"
            aria-selected={view === shown}
            tabIndex={view === shown ? 0 : -1}
            data-knowledge-tab={view}
            onClick={() => onView(view)}
            onKeyDown={onKey}
          >
            {names[view]}
            {count !== undefined && fit === "counts" && (
              <span data-knowledge-view-count="">{formatNumber(count)}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
