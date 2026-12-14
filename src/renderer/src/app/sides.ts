import { useShellStore } from "./store";

/**
 * Says on the root which sides of the window are switched off, for the
 * stylesheet (design/styles.css, "Sides"). It follows the store directly, so
 * the attribute is in place before anything re-renders and measures the window.
 */
export function startSides(): () => void {
  const show = ({ leftSide, rightSide }: { leftSide: boolean; rightSide: boolean }) => {
    document.documentElement.toggleAttribute("data-left-side-off", !leftSide);
    document.documentElement.toggleAttribute("data-right-side-off", !rightSide);
  };
  show(useShellStore.getState());
  return useShellStore.subscribe(show);
}
