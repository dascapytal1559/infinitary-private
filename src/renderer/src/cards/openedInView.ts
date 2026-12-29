import { type RefObject, useEffect } from "react";

/**
 * Opened at the foot of a thread's list, what a fold shows scrolls into view
 * as far as it can without scrolling the fold's own line away.
 */
export function useOpenedInView(
  open: boolean,
  fold: RefObject<HTMLElement | null>,
  shown: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const list = fold.current?.closest("[data-thread-messages]");
    if (!open || !fold.current || !shown.current || !list) return;
    const box = list.getBoundingClientRect();
    const over = shown.current.getBoundingClientRect().bottom - box.bottom;
    const room = fold.current.getBoundingClientRect().top - box.top - 8;
    if (over > 0) list.scrollTop += Math.min(over, Math.max(0, room));
  }, [open, fold, shown]);
}
