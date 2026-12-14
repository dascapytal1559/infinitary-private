// The crew's label buttons as the orbit loop writes them, and their stacking
// order where they overlap.
import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { writeStyle } from "./domWrites";
import { type FocusLightInput, lightTarget } from "./focusLight";
import { CREW_MODEL_LABEL, type CrewLabel, crewLabelOrder, type StackedLabel } from "./modelLabels";
import type { CrewmateFrame } from "./orbitFrame";

/** The class a crewmate's name button takes while it stands in for its glyph. */
export const GLYPH_TARGET_CLASS = "fm-computer-crew-target";

/** A label as the loop draws it: its anchor point in screen px. */
export type DrawnLabel = Pick<StackedLabel, "id" | "ring" | "angle" | "lit"> & {
  x: number;
  y: number;
};

export function LabelLines({ label }: { label: CrewLabel | undefined }) {
  return (
    <>
      {label?.title && (
        <span className="fm-crew-label-title">
          <span className="fm-crew-label-words">{label.title}</span>
        </span>
      )}
      {label?.model && (
        <span className="fm-crew-label-model">
          <span className="fm-crew-label-words">{label.model}</span>
        </span>
      )}
    </>
  );
}

/** Writes one button and its anchor for this frame; returns whether it is hidden. */
export function writeLabelButton(
  element: HTMLButtonElement,
  cm: CrewmateFrame,
  widthPx: number,
  glyphTarget: boolean,
): boolean {
  const glyphPx = glyphTarget ? `${Math.max(24, cm.size)}px` : "";
  if (element.style.width !== glyphPx) element.style.width = glyphPx;
  if (element.style.height !== glyphPx) element.style.height = glyphPx;
  const maxWidth = glyphTarget ? "" : `${widthPx}px`;
  if (element.style.maxWidth !== maxWidth) element.style.maxWidth = maxWidth;
  if (element.classList.contains(GLYPH_TARGET_CLASS) !== glyphTarget)
    element.classList.toggle(GLYPH_TARGET_CLASS, glyphTarget);
  if (cm.computerId && element.dataset.crewComputer !== cm.computerId)
    element.dataset.crewComputer = cm.computerId;
  else if (!cm.computerId && element.dataset.crewComputer) delete element.dataset.crewComputer;
  const hidden = cm.unfold <= 0.01;
  if (element.hidden !== hidden) element.hidden = hidden;
  // The anchor fades only while its crewmate unfolds; the depth is on the words.
  if (element.parentElement) {
    writeStyle(element.parentElement, "opacity", String(cm.unfold));
    // Two places, or every frame would restyle every label.
    writeStyle(element.parentElement, "--crew-label-depth", cm.alpha.toFixed(2));
  }
  return hidden;
}

/**
 * Stacks the labels as `crewLabelOrder` rules. The loop passes what it drew;
 * a change of the label being read, or of a label's size, restacks the last
 * pass, with no frame to draw.
 */
export function useLabelStack(
  buttons: RefObject<Map<string, HTMLButtonElement>>,
  reading: string | null,
): (drawn?: DrawnLabel[]) => void {
  const last = useRef<DrawnLabel[]>([]);
  const read = useRef(reading);
  read.current = reading;
  // Measured when the words change, never per frame.
  const sizes = useRef(new WeakMap<Element, { width: number; height: number }>());
  const sizer = useRef<ResizeObserver | null>(null);
  const stack = useCallback(
    (drawn?: DrawnLabel[]) => {
      if (drawn) last.current = drawn;
      const boxes = last.current.flatMap(({ x, y, ...label }) => {
        const element = buttons.current.get(label.id);
        const size = element && sizes.current.get(element);
        if (!size?.width) return [];
        const half = size.width / 2;
        return { ...label, left: x - half, right: x + half, top: y - size.height, bottom: y };
      });
      crewLabelOrder(boxes, read.current).forEach((id, i) => {
        const anchor = buttons.current.get(id)?.parentElement;
        if (anchor) writeStyle(anchor, "z-index", String(i + 1));
      });
    },
    [buttons],
  );
  useLayoutEffect(() => {
    sizer.current ??= new ResizeObserver((entries) => {
      for (const { target, borderBoxSize } of entries) {
        const box = borderBoxSize[0];
        if (box) sizes.current.set(target, { width: box.inlineSize, height: box.blockSize });
      }
      // The reduced-motion still has no next frame to take a new size up.
      stack();
    });
    // Observing a button again is a no-op, so only a new one is measured.
    for (const element of buttons.current.values()) sizer.current.observe(element);
  });
  useLayoutEffect(
    () => () => {
      sizer.current?.disconnect();
      sizer.current = null;
    },
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: the label being read changes the order with no frame to draw.
  useLayoutEffect(() => stack(), [reading, stack]);
  return stack;
}

/**
 * A drawn label as the stack orders it: hung from the middle of its bottom
 * edge, lit as its light is heading, so the order does not flip mid-fade.
 */
export function drawnLabel(
  cm: CrewmateFrame,
  ring: number,
  placement: { x: number; y: number },
  scale: number,
  focus: FocusLightInput,
): DrawnLabel {
  return {
    id: cm.id,
    ring,
    angle: cm.angle ?? 0,
    lit: lightTarget(focus, cm.id) === 1,
    x: placement.x * scale,
    y: placement.y * scale - CREW_MODEL_LABEL.gapPx,
  };
}
