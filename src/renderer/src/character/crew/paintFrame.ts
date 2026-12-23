import { drawMeteorSky, type MeteorFrame } from "../meteors";
import { drawSupernovaBlast, type SupernovaFrame } from "../supernova";
import { drawWarpBackdrop, type WarpFrame } from "../warp";
import { HOME_COMPUTER } from "./computers";
import { crewMotion } from "./crewMotion";
import {
  type CrewColors,
  drawConstellation,
  drawCrewmate,
  drawDependencyLink,
  drawGalaxyDust,
  drawPacket,
  drawStarJoin,
} from "./crewmate";
import { drawWebCrewmate, drawWebLinks, drawWebPulses, drawWebSpokes } from "./crewWebPaint";
import type { OrbitFrame } from "./orbit";
import { paintOrganizations } from "./organizationMarks";
import { paintComputerRings, paintProjectPath, paintSunGlows, paintTwinArcs } from "./projectSuns";

export type Layer = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
/** A crew canvas's size, CSS px, centered on the Firstmate. */
export type CanvasBox = { width: number; height: number };

export function layerOf(canvas: HTMLCanvasElement | null, box: CanvasBox): Layer | null {
  if (!canvas) return null;
  // A scene crew motion draws larger than its natural size keeps its sharpness.
  const dpr = (window.devicePixelRatio || 1) * Math.max(1, crewMotion.size);
  const w = Math.round(box.width * dpr);
  const h = Math.round(box.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { canvas, ctx };
}

/** Clear both layers and paint a frame's crew and packets on them. */
export function paintFrame(
  near: Layer,
  far: Layer,
  box: CanvasBox,
  frame: OrbitFrame,
  colors: CrewColors,
  now: number,
  inspected: string | null,
  warp: WarpFrame | null,
  supernova: SupernovaFrame | null,
  meteors: MeteorFrame | null,
  scale: number,
): void {
  near.ctx.clearRect(0, 0, box.width, box.height);
  far.ctx.clearRect(0, 0, box.width, box.height);
  const cx = box.width / 2;
  const cy = box.height / 2;
  // A warp's wormhole and stars lie behind every crewmate and the character.
  if (warp) {
    const seated = new Set(frame.programs.flatMap((p) => p.nodes.map((n) => n.id)));
    const riders = frame.crew.filter(
      (cm) =>
        cm.phase === "orbiting" &&
        (cm.computerId ?? HOME_COMPUTER) === HOME_COMPUTER &&
        !seated.has(cm.id) &&
        (cm.star ?? 0) < 0.5,
    ).length;
    drawWarpBackdrop(
      far.ctx,
      warp,
      cx,
      cy,
      { acc: colors.accent, hot: colors.hot, boost: colors.boost },
      riders,
    );
  }
  // So do a supernova's blast and a meteor fidget's sky, which reach through the crew's orbits.
  const lightOf = (heat: number) => ({
    wire: [0, 1, 2].map(
      (i) =>
        (colors.accent[i] as number) +
        ((colors.hot[i] as number) - (colors.accent[i] as number)) * heat,
    ) as [number, number, number],
    bg: colors.bg ?? [5, 7, 13],
    boost: colors.boost,
  });
  if (supernova) drawSupernovaBlast(far.ctx, supernova, cx, cy, lightOf(supernova.heat));
  if (meteors) drawMeteorSky(far.ctx, meteors, cx, cy, lightOf(meteors.heat), false);
  // The large fleet's star dust lies along the galaxy's arms, behind every crewmate.
  if (frame.galaxy) drawGalaxyDust(far.ctx, frame.galaxy.dust, cx, cy, colors);
  paintProjectPath(far.ctx, frame.projectPath, cx, cy, scale, colors);
  paintComputerRings(far.ctx, frame.computerRings, cx, cy, scale, colors);
  paintOrganizations(far.ctx, frame.organizations ?? [], cx, cy, scale, colors);
  paintTwinArcs(far.ctx, frame.suns ?? [], frame.twins, cx, cy, scale, colors);
  paintSunGlows(far.ctx, frame.suns ?? [], cx, cy, scale, colors);
  const byId = new Map(frame.crew.map((cm) => [cm.id, cm]));
  // A constellation lies flat at its mark's depth, under the crew it seats.
  for (const program of frame.programs) {
    const ctx = program.depth >= 0.5 ? near.ctx : far.ctx;
    drawConstellation(ctx, program, cx, cy, colors);
    if (frame.web) drawWebSpokes(ctx, program, frame.web.blend, cx, cy, colors);
  }
  // The crew web's links lie under its lights (./crewWebPaint.ts).
  if (frame.web) drawWebLinks(near.ctx, far.ctx, frame.web, byId, cx, cy, colors, inspected);
  // The hairline joining the fixed stars lies under them (INF-3634).
  for (const join of frame.starJoins ?? []) {
    const from = byId.get(join.fromId);
    const to = byId.get(join.toId);
    if (from && to) drawStarJoin(near.ctx, from, to, cx, cy, colors);
  }
  for (const link of frame.links) {
    const from = byId.get(link.fromId);
    const to = byId.get(link.toId);
    if (!from || !to) continue;
    drawDependencyLink(
      near.ctx,
      from,
      to,
      cx,
      cy,
      colors,
      inspected === from.id || inspected === to.id,
      link.kind,
    );
  }
  for (const cm of frame.crew) {
    // The far leg goes behind the character; a spark still inside the
    // core (early travel) stays in front, where the eyes' light lives.
    const inFront = cm.depth >= 0.5 || cm.spark > 0.7;
    const ctx = inFront ? near.ctx : far.ctx;
    if (cm.web) drawWebCrewmate(ctx, cm, cx, cy, colors, now, inspected === cm.id);
    else drawCrewmate(ctx, cm, cx, cy, colors, now);
  }
  if (frame.web) drawWebPulses(near.ctx, frame.web, byId, cx, cy, colors);
  for (const p of frame.packets) drawPacket(near.ctx, p, cx, cy, colors);
  // The storm's nearest streaks fall in front of the crew and the first mate.
  if (meteors) drawMeteorSky(near.ctx, meteors, cx, cy, lightOf(meteors.heat), true);
}
