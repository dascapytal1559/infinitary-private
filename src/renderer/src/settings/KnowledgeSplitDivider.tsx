import * as m from "@shared/i18n/messages.generated";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import {
  clampKnowledgeListShare,
  clampKnowledgeListWidth,
  stepKnowledgeSplit,
} from "./knowledgeSplit";

/**
 * The draggable vertical divider between the Settings → Knowledge list pane
 * and inspector (docs/knowledge.md, "Settings → Knowledge"): follows the app's
 * `CardEdges` WAI-ARIA vertical separator pattern with pointer-capture drag,
 * arrow/Home/End keys, and Enter or double-click to return to the 3-9 default.
 */
export function KnowledgeSplitDivider({
  share,
  bodyRef,
  onChange,
  onReset,
  onDragging,
}: {
  share: number;
  bodyRef: RefObject<HTMLDivElement | null>;
  onChange: (share: number, commit: boolean) => void;
  onReset: () => void;
  onDragging: (dragging: boolean) => void;
}) {
  const [bodyWidth, setBodyWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  const held = useRef<{
    pointer: number;
    startX: number;
    startPx: number;
    totalPx: number;
    rtl: boolean;
    lastShare: number;
    moved: boolean;
  } | null>(null);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const measure = () => setBodyWidth(Math.round(body.clientWidth));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    return () => observer.disconnect();
  }, [bodyRef]);

  const effectiveShare = clampKnowledgeListShare(share, bodyWidth);
  const minPercent =
    bodyWidth > 0 ? Math.round((clampKnowledgeListWidth(0, bodyWidth) / bodyWidth) * 100) : 15;
  const maxPercent =
    bodyWidth > 0
      ? Math.round((clampKnowledgeListWidth(bodyWidth, bodyWidth) / bodyWidth) * 100)
      : 85;
  const nowPercent = Math.round(effectiveShare * 100);

  const finishDrag = (commit: boolean) => {
    const current = held.current;
    if (!current) return;
    held.current = null;
    setDragging(false);
    onDragging(false);
    if (commit && current.moved) onChange(current.lastShare, true);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable window splitter (WAI-ARIA separator with a value), which an <hr> cannot be
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={m.settingsKnowledgeResize()}
      aria-valuemin={minPercent}
      aria-valuemax={maxPercent}
      aria-valuenow={nowPercent}
      tabIndex={0}
      className="fm-kb-divider"
      data-knowledge-divider=""
      data-dragging={dragging ? "" : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const body = bodyRef.current;
        const totalPx = body?.clientWidth ?? 0;
        if (!body || totalPx <= 0) return;
        event.preventDefault();
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic pointer events in tests may carry no live pointer to capture.
        }
        const startPx = clampKnowledgeListWidth(share * totalPx, totalPx);
        const rtl = getComputedStyle(body).direction === "rtl";
        held.current = {
          pointer: event.pointerId,
          startX: event.clientX,
          startPx,
          totalPx,
          rtl,
          lastShare: startPx / totalPx,
          moved: false,
        };
        setDragging(true);
        onDragging(true);
      }}
      onPointerMove={(event) => {
        const start = held.current;
        if (!start || start.pointer !== event.pointerId) return;
        const dirSign = start.rtl ? -1 : 1;
        const nextPx = clampKnowledgeListWidth(
          start.startPx + dirSign * (event.clientX - start.startX),
          start.totalPx,
        );
        const nextShare = nextPx / start.totalPx;
        start.lastShare = nextShare;
        start.moved = true;
        onChange(nextShare, false);
      }}
      onPointerUp={(event) => {
        if (held.current?.pointer !== event.pointerId) return;
        finishDrag(true);
      }}
      onPointerCancel={() => finishDrag(true)}
      onLostPointerCapture={() => finishDrag(true)}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === "Enter" && event.repeat) return;
        const body = bodyRef.current;
        const totalPx = body?.clientWidth || bodyWidth || 1040;
        const rtl = body ? getComputedStyle(body).direction === "rtl" : false;
        const step = stepKnowledgeSplit(effectiveShare, event.key, totalPx, rtl);
        if (!step) return;
        event.preventDefault();
        if (step.reset) onReset();
        else onChange(step.share, true);
      }}
    >
      <span className="fm-kb-divider-grip" aria-hidden="true" />
    </div>
  );
}
