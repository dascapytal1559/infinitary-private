import type { OrbitFrame } from "./orbitFrame";
import { ORGANIZATION_WASH } from "./organizationMarks";
import { RING_REACH } from "./projectSeats";
import { SUN_GLOW_PX, TWIN_LIFT } from "./projectSuns";

/**
 * How far the marks of grouped crew reach, for the canvases that hold them
 * (`drawnBox`): the rings the groups sit on, each organization's ring and wash,
 * the lit suns' glows and the arc between a project's suns. A ring reaches past
 * its groups on every side none of them stands on. `scale` is the scene's fit,
 * which lines and glows undo to keep their size on screen.
 */
export function reachGroups(
  frame: Pick<OrbitFrame, "projectPath" | "computerRings" | "organizations" | "suns" | "twins">,
  scale: number,
  reach: (at: { x: number; y: number }, by: number) => void,
): void {
  const line = 1 / scale;
  const ring = (x: number, y: number, across: number, down: number) =>
    reach({ x: Math.abs(x) + across * RING_REACH.x, y: Math.abs(y) + down * RING_REACH.y }, line);
  if (frame.projectPath) ring(0, 0, frame.projectPath.across, frame.projectPath.down);
  for (const { x, y, ring: radius } of frame.computerRings ?? []) ring(x, y, radius, radius);
  for (const { x, y, reach: crews } of frame.organizations ?? []) {
    // The wash lies past the ring, whose radius is never more than the crews' reach.
    const radius = crews + ORGANIZATION_WASH.pastPx;
    ring(x, y, radius, radius);
  }
  const suns = frame.suns ?? [];
  for (const sun of suns) if (sun.glow) reach(sun, SUN_GLOW_PX / scale);
  if (frame.twins === undefined) return;
  const ends = suns.filter((sun) => sun.projectId === frame.twins);
  for (let i = 1; i < ends.length; i++) {
    const from = ends[i - 1] as { x: number; y: number };
    const to = ends[i] as { x: number; y: number };
    const lift = Math.hypot(to.x - from.x, to.y - from.y) * TWIN_LIFT;
    reach(from, line);
    reach(to, line);
    // The curve stays inside its two ends and the point it bends toward.
    reach({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - lift }, line);
  }
}
