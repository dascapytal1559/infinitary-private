import { createContext, type RefObject, useContext, useEffect, useRef } from "react";

/** Has a thread's list read again whether it stands at its foot, which decides whether it follows. */
export const ThreadMeasure = createContext(() => {});

/**
 * What a fold in a thread's list shows scrolls into view as far as it can
 * without scrolling the fold's own line away. The list then measures itself
 * before its own scroll event, which reads a list that grew at its foot as
 * one to take back there, past the first of what was opened.
 */
export function useOpenedInView(
  open: boolean,
  fold: RefObject<HTMLElement | null>,
  shown: RefObject<HTMLElement | null>,
): void {
  const measure = useContext(ThreadMeasure);
  const was = useRef(open);
  useEffect(() => {
    if (was.current === open) return;
    was.current = open;
    const list = fold.current?.closest("[data-thread-messages]");
    if (open && fold.current && shown.current && list) {
      const box = list.getBoundingClientRect();
      const over = shown.current.getBoundingClientRect().bottom - box.bottom;
      const room = fold.current.getBoundingClientRect().top - box.top - 8;
      if (over > 0) list.scrollTop += Math.min(over, Math.max(0, room));
    }
    measure();
  }, [open, fold, shown, measure]);
}
