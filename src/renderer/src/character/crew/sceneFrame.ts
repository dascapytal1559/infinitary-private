import { CLUSTER_LAYOUT } from "./computers";
import { DEFAULT_ORBIT, type OrbitFrame } from "./orbit";

/**
 * Framing the crew scene to the room the rails' reservations leave
 * (INF-8767's approved plan). docs/crew-orbits.md, "The room the panels leave", says
 * what each rail reserves. `sceneHeightFit` gives the fit to the window's
 * height; the width comes from the room.
 */

/** How far the scene reaches each side of the first mate's center, scene px, clear air included. */
export type SceneReach = { left: number; right: number };

/**
 * Where the first mate goes when the panels are uneven: `slide` moves it
 * the least distance that keeps the scene in the room (the captain's
 * answer); `keep` leaves it at the window's center and shrinks further.
 */
export type FirstMatePlace = "slide" | "keep";

export type SceneFrameInput = {
  /** The window's width, px. */
  width: number;
  /** Px each rail reserves from the window's side. */
  rails: { left: number; right: number };
  reach: SceneReach;
  /** The fit to the window's height, already at or over its floor where it has one. */
  heightFit: number;
  firstMate?: FirstMatePlace;
  /** Px right of the window's center the first mate stands while the room allows; 0 is the center. */
  prefer?: number;
  /**
   * With two computers on the stage, the scene point, px right of the first
   * mate's center, that stands where the first mate otherwise would (the
   * scene's `middle`, ./orbitFrame.ts).
   */
  middle?: number;
  /**
   * Crew motion's size (./crewMotion.ts), times the fit: 1 fits the room,
   * and past 1 the scene may reach beyond it, as the person chose.
   */
  size?: number;
};

/** The scene's scale, and how far the first mate sits right of the window's center, px. */
export type SceneFrame = { scale: number; offset: number };

/**
 * A crewmate's glyph reaches this far past its orbit: half the largest
 * glyph with its nearest depth cue (orbit.ts sizes it `glyph * (0.84 +
 * 0.32 * depth)`), so a whole glyph is in the reach, not only its center.
 */
const GLYPH_REACH_PX = (DEFAULT_ORBIT.glyph * 1.16) / 2;

/**
 * How far the painted scene reaches left and right of the first mate's
 * center, from its orbits rather than its crew: every crewmate at rest sits
 * on its orbit, an idle one a share further out, so the reach holds still
 * while they circle; it changes as crew go out or come home, and the
 * stylesheet glides it (./scene.css). A fixed star (./fixedStars.ts) holds its own place in
 * the sky and counts where it is. Clear air from the room's edges is added.
 * Groups that travel a ring round the first mate take their orbits with them,
 * so there the reach is the whole turn's, clear air and all.
 */
export function sceneReach(frame: Pick<OrbitFrame, "orbits" | "crew" | "scene">): SceneReach {
  let left = 0;
  let right = 0;
  const out = 1 + DEFAULT_ORBIT.idleOffset;
  for (const orbit of frame.scene?.turning ? [] : frame.orbits) {
    const cos = Math.cos(orbit.angle);
    const sin = Math.sin(orbit.angle);
    const half = Math.sqrt((orbit.major * cos) ** 2 + (orbit.minor * sin) ** 2) * out;
    right = Math.max(right, orbit.x + half);
    left = Math.max(left, half - orbit.x);
  }
  for (const c of frame.crew) {
    if ((c.star ?? 0) <= 0 || c.phase === "leaving") continue;
    right = Math.max(right, c.x);
    left = Math.max(left, -c.x);
  }
  const pad = GLYPH_REACH_PX + CLUSTER_LAYOUT.sideMarginPx;
  if (frame.scene?.turning) {
    // The far side reaches halfWidth; the near side as far short of it as the middle is off center.
    const far = Math.max(left, right, frame.scene.halfWidth - pad);
    const middle = frame.scene.middle ?? 0;
    left = far - Math.max(0, 2 * middle);
    right = far + Math.min(0, 2 * middle);
  }
  if (left === 0 && right === 0) return { left: 0, right: 0 };
  // Whole px, as the stylesheet is given them, so the loop and a still frame agree.
  return { left: Math.ceil(left + pad), right: Math.ceil(right + pad) };
}

/**
 * The scene's scale and the first mate's place in the room. The scale is the
 * smallest of the height fit and the room's width over the scene's,
 * never under the floor from the width; then `slide` moves the first mate
 * from the window's center, or with two computers their middle there, only
 * as far as keeps the whole scene inside the room, and centers the scene in
 * the room when even the floor cannot fit it.
 */
export function frameScene(input: SceneFrameInput): SceneFrame {
  const { width, rails, reach, heightFit } = input;
  const firstMate = input.firstMate ?? "slide";
  const left = Math.max(0, reach.left);
  const right = Math.max(0, reach.right);
  // Where the first mate stands while the room allows: the window's center,
  // or the stage's while a side shows nothing (docs/renderer.md, "Sides").
  const prefer = input.prefer ?? 0;
  const mid = width / 2 + prefer;
  const roomLeft = rails.left;
  const roomRight = width - rails.right;
  const room = Math.max(0, roomRight - roomLeft);
  let widthFit = Number.POSITIVE_INFINITY;
  if (firstMate === "slide") {
    if (left + right > 0) widthFit = room / (left + right);
  } else {
    if (left > 0) widthFit = Math.min(widthFit, Math.max(0, mid - roomLeft) / left);
    if (right > 0) widthFit = Math.min(widthFit, Math.max(0, roomRight - mid) / right);
  }
  const scale = Math.min(heightFit, Math.max(CLUSTER_LAYOUT.minFit, widthFit)) * (input.size ?? 1);
  if (firstMate === "keep") return { scale, offset: prefer };
  const lo = roomLeft + left * scale - width / 2;
  const hi = roomRight - right * scale - width / 2;
  const want = prefer - (input.middle ?? 0) * scale;
  const offset = lo <= hi ? Math.min(Math.max(want, lo), hi) : (lo + hi) / 2;
  return { scale, offset };
}

/**
 * The same framing for the stylesheet, under the scene's own custom
 * properties (CrewOrbit.tsx, ./scene.css): `--crew-room-left` and
 * `--crew-room-right`, which glide as a rail opens or folds, and
 * `--crew-reach-left` and `--crew-reach-right`, which the loop writes. A
 * still frame under reduced motion keeps fitting as the window or a panel
 * changes. Only the app's own place for the first mate, slide, has a stylesheet form.
 */
export function frameSceneScaleCss(heightFit: string, size = 1): string {
  const room = "(100vw - var(--crew-room-left) - var(--crew-room-right))";
  // The added hair keeps an empty scene's division finite.
  const across = "(var(--crew-reach-left) + var(--crew-reach-right) + 0.001px)";
  const fit = `min(${heightFit}, max(${CLUSTER_LAYOUT.minFit}, ${room} / ${across}))`;
  return size === 1 ? fit : `calc(${fit} * ${size})`;
}

/** `frameScene`'s slide for the stylesheet, px right of the window's center, from `--crew-rest-scale` and `--crew-middle`. */
export const FRAME_SCENE_OFFSET_CSS = (() => {
  const lo = "(var(--crew-room-left) + var(--crew-reach-left) * var(--crew-rest-scale) - 50vw)";
  const hi = "(50vw - var(--crew-room-right) - var(--crew-reach-right) * var(--crew-rest-scale))";
  const middle = `((${lo} + ${hi}) / 2)`;
  const want = "(var(--stage-shift, 0px) - var(--crew-middle, 0px) * var(--crew-rest-scale))";
  // CSS clamp lets its lower bound win when the bounds cross; widening both
  // to the middle makes the crossed case the room's middle, as frameScene does.
  return `clamp(min(${lo}, ${middle}), ${want}, max(${hi}, ${middle}))`;
})();

/** The home formation's square, and the window height it keeps for the activity line and input. */
export const CREW_FIT = { extentPx: 560, reservePx: 224 } as const;

/**
 * How far a short window shrinks the crowded formation (CSS): 1 down to a
 * window CREW_FIT.reservePx taller than the formation, then less.
 */
export function crewWindowFit(extent: number = CREW_FIT.extentPx): string {
  return `min(1, (100vh - ${CREW_FIT.reservePx}px) / ${extent}px)`;
}

/**
 * How far the scene shrinks for the window's height (`OrbitFrame.scene`
 * with several computers): the short-window fit as at home, and less when
 * the window is shorter than the wings, never under the floor. With one
 * computer the original small ring stays at scale 1 and the crowded
 * formation takes the short-window fit as it blends in. The width is the
 * room the open panels leave (`frameScene`).
 */
export function sceneHeightFit(
  frame: Pick<OrbitFrame, "scene" | "planeBlend">,
  height: number,
  extent: number = CREW_FIT.extentPx,
): number {
  const room = height - CREW_FIT.reservePx;
  const need = frame.scene;
  if (!need) return 1 + frame.planeBlend * (Math.min(1, room / extent) - 1);
  return Math.max(
    CLUSTER_LAYOUT.minFit,
    Math.min(1, room / extent, room / (2 * Math.max(1, need.halfHeight))),
  );
}
/** `sceneHeightFit` for the stylesheet, so a still frame keeps fitting as the window changes. */
export function sceneHeightFitCss(
  need: OrbitFrame["scene"],
  extent: number = CREW_FIT.extentPx,
): string {
  if (!need) return `calc(1 + var(--crew-plane-blend, 0) * (${crewWindowFit(extent)} - 1))`;
  const room = `(100vh - ${CREW_FIT.reservePx}px)`;
  const height = Math.round(2 * Math.max(1, need.halfHeight));
  return `max(${CLUSTER_LAYOUT.minFit}, min(1, ${room} / ${extent}px, ${room} / ${height}px))`;
}

/**
 * The room and the reach as the scene's own glide has reached them
 * (./scene.css): the px each rail holding an expanded panel takes, and how
 * far the scene reaches each side. The stylesheet fits and slides the scene
 * from the same values, so the hit tests read what is drawn.
 */
export function sceneGlide(wrap: HTMLElement | null): {
  rails: SceneReach;
  reach: SceneReach;
  prefer: number;
  middle: number;
} {
  if (!wrap)
    return { rails: { left: 0, right: 0 }, reach: { left: 0, right: 0 }, prefer: 0, middle: 0 };
  const styles = getComputedStyle(wrap);
  const read = (name: string) => {
    const value = Number.parseFloat(styles.getPropertyValue(name));
    return Number.isFinite(value) ? value : 0;
  };
  return {
    rails: { left: read("--crew-room-left"), right: read("--crew-room-right") },
    reach: { left: read("--crew-reach-left"), right: read("--crew-reach-right") },
    prefer: read("--stage-shift"),
    middle: read("--crew-middle"),
  };
}

/** The rails' room as the stylesheet sets it, before the scene's glide. */
export function roomKeyOf(wrap: HTMLElement | null): string {
  if (!wrap) return "";
  const styles = getComputedStyle(wrap);
  const read = (name: string) => styles.getPropertyValue(name);
  return `${read("--crew-stage-rail-left")}:${read("--crew-stage-rail-right")}:${read("--stage-shift")}`;
}
