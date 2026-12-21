import { CONSTELLATION, ringLight } from "./constellation";
import { type CrewColors, rgba } from "./crewmate";
import { onRing } from "./projectSeats";

/** One stroke of a program's own ring at its least size, screen px: every tilted ring's line is made of these. */
const STROKES_AT_LEAST = 48;
const STROKE_PX = (2 * Math.PI * CONSTELLATION.ringPx) / STROKES_AT_LEAST;

/**
 * A ring on the crew's plane, drawn as the line a program's parts circle on:
 * short round-capped strokes, one screen pixel wide at any scene scale, that
 * brighten evenly from the far end to the near one. `across` and `down` are
 * its radius across and up and down the screen, scene px.
 */
export function paintRingLine(
  ctx: CanvasRenderingContext2D,
  { x, y, across, down }: { x: number; y: number; across: number; down: number },
  scale: number,
  colors: CrewColors,
  light = 1,
): void {
  const quiet = colors.quiet ?? colors.accent;
  const strokes = Math.max(
    STROKES_AT_LEAST,
    Math.round((Math.PI * (across + down) * scale) / STROKE_PX),
  );
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineWidth = 1 / scale;
  let from = onRing(0, 1);
  for (let i = 1; i <= strokes; i++) {
    const to = onRing((i / strokes) * 2 * Math.PI, 1);
    ctx.strokeStyle = rgba(quiet, ringLight((from.near + to.near) / 2) * light);
    ctx.beginPath();
    ctx.moveTo(x + from.x * across, y + from.y * down);
    ctx.lineTo(x + to.x * across, y + to.y * down);
    ctx.stroke();
    from = to;
  }
  ctx.restore();
}
