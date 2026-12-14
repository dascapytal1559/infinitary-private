import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** The track's distance from the top and bottom of the scroll area, in px. */
const INSET = 4;
const MIN_THUMB = 16;
/** A wheel event counted in lines rather than pixels moves this far per line. */
const LINE_PX = 16;

type Line = { height: number; thumb: number; top: number };

function lineOf(body: HTMLElement, newestLast: boolean): Line | null {
  const { scrollHeight, clientHeight, scrollTop } = body;
  const range = scrollHeight - clientHeight;
  const height = clientHeight - 2 * INSET;
  if (range <= 0 || height <= 0) return null;
  const thumb = Math.min(
    height,
    Math.max(MIN_THUMB, Math.round((height * clientHeight) / scrollHeight)),
  );
  // A column-reverse scroller rests at 0 on its end and counts down to -range.
  const passed = newestLast ? range + scrollTop : scrollTop;
  const top = Math.round((height - thumb) * Math.min(1, Math.max(0, passed / range)));
  return { height, thumb, top };
}

/**
 * The scroll line a side panel's body draws in place of the native bar (design
 * skill components/panel/Panel.prompt.md, "The scroll line"). It lies over the
 * body's end margin, so the rows keep their width whether or not it shows.
 * Keys, the trackpad and assistive technology scroll the body itself, so the
 * line is hidden from the latter.
 */
export function PanelScrollLine({ body, newestLast }: { body: HTMLElement; newestLast: boolean }) {
  const [line, setLine] = useState<Line | null>(null);
  const [dragging, setDragging] = useState(false);
  const grip = useRef<{ y: number; scrollTop: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const next = lineOf(body, newestLast);
      // The line can leave under a held thumb, and React hears no
      // lostpointercapture from an element that has left.
      if (!next) {
        grip.current = null;
        setDragging(false);
      }
      setLine((was) =>
        was?.height === next?.height && was?.thumb === next?.thumb && was?.top === next?.top
          ? was
          : next,
      );
    };
    // A body's scroll height changes without its own box changing: a child or
    // a panel's frame grows, or content is added.
    const sizes = new ResizeObserver(measure);
    const watch = () => {
      sizes.disconnect();
      for (const element of [body, ...body.querySelectorAll(":scope > *, iframe")])
        sizes.observe(element);
    };
    const contents = new MutationObserver((records) => {
      // Only added or removed elements change what there is to watch.
      if (records.some((record) => record.type === "childList")) watch();
      measure();
    });
    contents.observe(body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
    body.addEventListener("scroll", measure, { passive: true });
    watch();
    measure();
    return () => {
      sizes.disconnect();
      contents.disconnect();
      body.removeEventListener("scroll", measure);
    };
  }, [body, newestLast]);

  // A panel's frame would take the pointer's moves from a drag that crosses it.
  useEffect(() => {
    if (!dragging) return;
    const root = document.documentElement;
    root.setAttribute("data-panel-scrolling", "");
    return () => root.removeAttribute("data-panel-scrolling");
  }, [dragging]);

  if (!line) return null;

  const release = () => {
    grip.current = null;
    setDragging(false);
  };
  const press = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // As a native bar does: focus stays where it was and no text is selected.
    event.preventDefault();
    const at = event.clientY - event.currentTarget.getBoundingClientRect().top;
    if (at < line.top) body.scrollTop -= body.clientHeight;
    else if (at > line.top + line.thumb) body.scrollTop += body.clientHeight;
    else {
      event.currentTarget.setPointerCapture(event.pointerId);
      grip.current = { y: event.clientY, scrollTop: body.scrollTop };
      setDragging(true);
    }
  };
  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const held = grip.current;
    const free = line.height - line.thumb;
    if (!held || free <= 0) return;
    const perPx = (body.scrollHeight - body.clientHeight) / free;
    body.scrollTop = held.scrollTop + (event.clientY - held.y) * perPx;
  };
  // The line is the body's sibling, so a wheel over it would not reach the body.
  const wheel = (event: React.WheelEvent) => {
    body.scrollTop +=
      event.deltaY *
      (event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? body.clientHeight : 1);
  };

  return (
    <div data-panel-scroll-anchor="" aria-hidden="true">
      <div
        data-panel-scroll-line=""
        data-dragging={dragging ? "" : undefined}
        style={{ height: line.height, bottom: INSET }}
        onPointerDown={press}
        onPointerMove={move}
        onLostPointerCapture={release}
        onWheel={wheel}
      >
        <div data-panel-scroll-track="" />
        <div data-panel-scroll-thumb="" style={{ height: line.thumb, top: line.top }} />
      </div>
    </div>
  );
}
