import { createContext, type RefObject, useContext, useEffect, useRef } from "react";
import { scrollerOf } from "./cardFind";

/** Has a thread's list read again whether it stands at its foot, which decides whether it follows. */
export const ThreadMeasure = createContext(() => {});

/** The air kept between a fold's words and the edge they are scrolled to. */
const AIR_PX = 8;

/**
 * What a fold in a thread's list shows scrolls into view as far as it can
 * without scrolling the fold's own line away, in each box that scrolls it: the
 * list, or the card's body where the thread stands below it at its full
 * height, then whatever cuts that box off. The list then measures itself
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
    const line = fold.current;
    const rest = shown.current;
    // What an inner box still cuts off is no outer one's to bring into view.
    let cut = Number.POSITIVE_INFINITY;
    // An inner box knows only its own top, so it can carry the fold's line past
    // an outer one's: that one scrolls back, by no more than it was carried.
    let carried = 0;
    if (open && line && rest)
      for (let scroller = scrollerOf(line); scroller; scroller = scrollerOf(scroller)) {
        const box = scroller.getBoundingClientRect();
        const over = Math.min(rest.getBoundingClientRect().bottom + AIR_PX, cut) - box.bottom;
        const room = line.getBoundingClientRect().top - box.top - AIR_PX;
        const from = scroller.scrollTop;
        scroller.scrollTop += Math.min(Math.max(0, over), Math.max(-carried, room));
        carried += scroller.scrollTop - from;
        cut = scroller.getBoundingClientRect().bottom;
      }
    measure();
  }, [open, fold, shown, measure]);
}
