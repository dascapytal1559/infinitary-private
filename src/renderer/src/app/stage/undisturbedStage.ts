import { type CSSProperties, useEffect, useLayoutEffect } from "react";
import { pagedIndex, stackOf, undisturbedCard } from "../stack";
import { useShellStore } from "../store";

/** The card's place with do not disturb on: the window's top margin down to the message box (design/styles.css). */
export const UNDISTURBED_PLACE = {
  top: "var(--undisturbed-top)",
  transform: "translateX(-50%)",
  "--card-max-height": "var(--undisturbed-height)",
} as CSSProperties;

/** Do not disturb folds the side panels whatever room they leave. */
export const UNDISTURBED_SIDES = { left: 0, right: 0, railsWidth: 0, panelsWidth: 0 };

/**
 * Do not disturb over the shown entry, which `offered` says can take it
 * (docs/renderer.md, "Do not disturb"). While it is on the page carries the
 * mark that hides what the styles name, and the Mac's window buttons are away.
 */
export function useUndisturbed(offered: boolean, cardId: string | undefined) {
  const quiet = useShellStore((s) => s.doNotDisturb);
  const beginDoNotDisturb = useShellStore((s) => s.beginDoNotDisturb);
  const leaveDoNotDisturb = useShellStore((s) => s.leaveDoNotDisturb);
  const on = offered && quiet !== null && undisturbedCard(quiet) === cardId;
  useLayoutEffect(() => {
    if (!on) return;
    document.documentElement.setAttribute("data-do-not-disturb", "");
    return () => document.documentElement.removeAttribute("data-do-not-disturb");
  }, [on]);
  useEffect(() => {
    if (!on) return;
    const control = (which: "hide-buttons" | "show-buttons") =>
      void window.infinitary.app.controlWindow(which).catch(() => {});
    control("hide-buttons");
    return () => control("show-buttons");
  }, [on]);
  return { undisturbed: on, beginDoNotDisturb, leaveDoNotDisturb };
}

/** The entry one page along, counted in the whole stack: paging leaves do not disturb first. */
export function pagedEntry(dir: 1 | -1): string | undefined {
  const { cardIndex, ...stack } = useShellStore.getState();
  const whole = stackOf(stack);
  return whole[pagedIndex(Math.min(cardIndex, whole.length - 1), whole.length, dir)]?.id;
}
