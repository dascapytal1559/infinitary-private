import type { CrewColors } from "./crewmate";
import { parseRgb } from "./domWrites";
import type { CanvasBox } from "./paintFrame";
import { sunGlowStrength } from "./projectSuns";
import { CREW_FIT } from "./sceneFrame";

// The two crew canvases (./CrewOrbit.tsx): their size, and the colors the
// stage's tokens give them. ./paintFrame.ts paints a frame across both.

/**
 * The whole stage around the Firstmate: the window - under the rails and the
 * input - and never less than the formation's square or, with several
 * computers, than the scene itself reaches. A crewmate's name fits its width,
 * and a warp, a supernova or a meteor fidget takes at least its height; the
 * canvases themselves are as large as what they draw (./canvasFit.ts).
 */
export function sceneBox(
  need: { halfWidth: number; halfHeight: number } | undefined,
  viewport: { width: number; height: number },
  extent: number,
): CanvasBox {
  const round = (value: number) => Math.ceil(value / 32) * 32;
  return {
    width: round(Math.max(viewport.width, 2 * (need?.halfWidth ?? 0), extent)),
    height: round(
      Math.max(viewport.height - CREW_FIT.reservePx, 2 * (need?.halfHeight ?? 0), extent),
    ),
  };
}

/** The crew's colors as the canvas's tokens stand, each kept from `last` where one cannot be read. */
export function readCrewColors(canvas: HTMLCanvasElement, last: CrewColors): CrewColors {
  // Live theme switches re-paint: the wire tokens follow data-theme and the color theme.
  const cs = getComputedStyle(canvas);
  const accent = cs.getPropertyValue("--wire-accent") || cs.getPropertyValue("--accent");
  const hot = cs.getPropertyValue("--wire-hot") || cs.getPropertyValue("--hot");
  return {
    accent: parseRgb(accent, last.accent),
    hot: parseRgb(hot, last.hot),
    quiet: parseRgb(cs.getPropertyValue("--fg-3"), last.quiet ?? [148, 156, 168]),
    bg: parseRgb(cs.getPropertyValue("--bg-0"), last.bg ?? [5, 7, 13]),
    boost: Number.parseFloat(cs.getPropertyValue("--wire-boost")) || 1,
    sunGlow: sunGlowStrength(canvas),
  };
}
