import { THREAD_STAGE_MARGIN } from "../../cards/threadGeometry";

/** Same symmetric clearance as the script, applied in the resize's layout. */
export const STAGE_CEILING = `calc(100vw - var(--stage-insets, 2 * max(var(--occupied-rail-left, 0px), var(--occupied-rail-right, 0px))) - ${THREAD_STAGE_MARGIN}px)`;
/** The stage's centre, `x` px along: the window's, unless a side shows nothing (design/styles.css, "Sides"). */
export const fromStageCentre = (x: number) => `calc(50% + var(--stage-shift, 0px) + ${x}px)`;

/**
 * A maximized Settings card keeps the message box under it, where any other
 * maximized card puts it aside (docs/renderer.md, "Settings on the stage"):
 * it takes the stage's width at a card's own height.
 */
export const coversMessageBox = (maximized: boolean, card: { settings?: boolean } | undefined) =>
  maximized && card?.settings !== true;
