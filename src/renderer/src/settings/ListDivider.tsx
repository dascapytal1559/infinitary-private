import * as m from "@shared/i18n/messages.generated";
import { useLayoutEffect, useRef, useState } from "react";
import { clampListWidth, MIN_LIST_PX, stepListWidth } from "./listWidth";
import "./listDivider.css";

/**
 * The edge between a list and its open entry, which the person drags
 * (docs/renderer.md, "List pages"): a window splitter with a value, as
 * `CardEdges` is. It stands in a column of its own, 0 px wide, directly in the
 * box the list and the entry share, whose width it reads.
 */
export function ListDivider({
  width,
  onWidth,
}: {
  /** The width the person set, which a narrow page shows less of. */
  width: number;
  onWidth: (px: number | null, keep: boolean) => void;
}) {
  const edge = useRef<HTMLDivElement>(null);
  const [pageWidth, setPageWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  const held = useRef<{ pointer: number; from: number; way: 1 | -1; last: number | null } | null>(
    null,
  );
  useLayoutEffect(() => {
    const box = edge.current?.parentElement;
    if (!box) return;
    const measure = () => setPageWidth(box.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const shown = clampListWidth(width, pageWidth);
  const rtl = () => edge.current !== null && getComputedStyle(edge.current).direction === "rtl";

  const drop = () => {
    const drag = held.current;
    held.current = null;
    setDragging(false);
    if (drag?.last != null) onWidth(drag.last, true);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable window splitter (WAI-ARIA separator with a value), which an <hr> cannot be
    <div
      ref={edge}
      role="separator"
      aria-orientation="vertical"
      aria-label={m.settingsListResize()}
      aria-valuemin={MIN_LIST_PX}
      aria-valuemax={clampListWidth(Number.POSITIVE_INFINITY, pageWidth)}
      aria-valuenow={Math.round(shown)}
      tabIndex={0}
      data-list-divider=""
      data-dragging={dragging ? "" : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // A test's pointer events may carry no live pointer to capture.
        }
        const way = rtl() ? -1 : 1;
        held.current = {
          pointer: event.pointerId,
          from: shown - way * event.clientX,
          way,
          last: null,
        };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const drag = held.current;
        if (drag?.pointer !== event.pointerId) return;
        drag.last = clampListWidth(drag.from + drag.way * event.clientX, pageWidth);
        onWidth(drag.last, false);
      }}
      onPointerUp={drop}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
      onDoubleClick={() => onWidth(null, true)}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === "Enter" && event.repeat) return;
        const next = stepListWidth(shown, event.key, pageWidth, rtl());
        if (next === undefined) return;
        event.preventDefault();
        onWidth(next, true);
      }}
    />
  );
}
