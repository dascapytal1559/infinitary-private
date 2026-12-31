import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { holdReadingAnchor, type ReadingAnchor, readingAnchor } from "../../cards/cardMaximize";
import { leadHeight } from "../../design/cards/cardLead";
import { focusWithRing } from "../../design/focus";

/** The control focus lands on once a size has changed, and whether it shows the keyboard's ring there. */
type SizeLanding = { control: string; ringed: boolean };

/**
 * A change of the shown entry's size (design skill ResponseCard, "Maximize"):
 * the same entry stays mounted, its body, answers and reply with it; only its
 * room changes, at once, and the reading place in its body holds.
 */
export function useStageSize(
  shell: RefObject<HTMLElement | null>,
  size: "usual" | "maximized" | "undisturbed",
) {
  const landing = useRef<SizeLanding | null>(null);
  const place = useRef<{ body: HTMLElement; anchor: ReadingAnchor } | null>(null);
  const drawn = useRef(size);
  const [, redraw] = useState(0);
  // The drawing a size changes in moves at once: the stage's lift does not ease it.
  const changed = drawn.current !== size;
  useLayoutEffect(() => {
    if (drawn.current === size) return;
    drawn.current = size;
    const held = place.current;
    place.current = null;
    const release = held?.body.isConnected ? holdReadingAnchor(held.body, held.anchor) : undefined;
    // From a key, focus goes to the control that undoes the change, as a click leaves it there.
    const to = landing.current;
    landing.current = null;
    if (to) {
      const control = shell.current?.querySelector<HTMLElement>(
        `:scope > [data-stage-entry="shown"] ${to.control}`,
      );
      if (control && to.ringed) focusWithRing(control);
      else control?.focus({ preventScroll: true });
    }
    // The lift eases again from the next drawing on.
    const frame = requestAnimationFrame(() => redraw((n) => n + 1));
    return () => {
      cancelAnimationFrame(frame);
      release?.();
    };
  }, [shell, size]);
  /** Asked before the size changes: the drawing that follows keeps this reading place and lands focus. */
  const holdPlace = (to: SizeLanding | null) => {
    const body = shell.current?.querySelector<HTMLElement>(
      ':scope > [data-stage-entry="shown"] [data-card-body]',
    );
    place.current = body
      ? {
          body,
          anchor: readingAnchor({
            top: body.scrollTop,
            height: body.clientHeight,
            scrollHeight: body.scrollHeight,
            lead: leadHeight(body),
          }),
        }
      : null;
    landing.current = to;
  };
  return { changed, holdPlace };
}
