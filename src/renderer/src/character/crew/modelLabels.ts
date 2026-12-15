import { HOME_GROUP } from "./crewGroups";
import type { CrewmateFrame } from "./orbit";
import { CREW_NAMES_UP_TO } from "./orbitalPlanes";

/** The label treatment, in actual screen pixels: the width holds a short title or model name. */
export const CREW_MODEL_LABEL = { maxWidthPx: 160, gapPx: 4, edgePx: 8 };

// i18n-exempt: the model family as its maker writes it
const MAKER_PREFIX = "Claude ";

/**
 * A model's name where space is short: the maker's word goes and the model and
 * its version stay. Settings, records and summaries keep the full name.
 */
export function shortModelName(name: string): string {
  return name.startsWith(MAKER_PREFIX) ? name.slice(MAKER_PREFIX.length).trim() || name : name;
}

/** Active painted orbits and the crew on them. Departing crew do not count;
 * historical ring-mode frames all share the same orbit.
 */
export function crewModelLabelsVisible(
  crew: readonly Pick<CrewmateFrame, "plane" | "phase" | "computerId">[],
): boolean {
  const active = crew.filter((frame) => frame.phase !== "leaving");
  return (
    active.length <= CREW_NAMES_UP_TO &&
    new Set(
      active.map((frame) =>
        frame.computerId ? `${frame.computerId}:${frame.plane ?? 0}` : (frame.plane ?? 0),
      ),
    ).size === 1
  );
}

/** Labels this close side to side, at any shared height, overlap. */
const OVERLAP_GAP_PX = 4;
/** Gaps between seats closer than this, rad, are the same gap: seats are evenly spaced. */
const SAME_GAP = 0.01;

/** One drawn label to stack: its ring, its crewmate's orbit angle and the box of its words, px. */
export type StackedLabel = {
  id: string;
  /** Its ring's place among the stage's groups. */
  ring: number;
  angle: number;
  /** Whether its project is lit, as the light is heading: true while nothing is focused. */
  lit: boolean;
  left: number;
  right: number;
  top: number;
  bottom: number;
};

const turn = (angle: number) => ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

/**
 * One ring's labels, back to front: a label stands in front of each label it
 * overlaps that is behind it along the turn (the captain: at six o'clock the
 * right one, at twelve the left one). Crew travel toward falling angles. A
 * ring has no first place, so every start is tried and the one breaking the
 * fewest overlapping pairs wins, ties going to the widest gap. Every pair
 * counts, not only neighbours: a crowded ring overlaps seats further apart.
 */
function ringOrder(labels: readonly StackedLabel[]): StackedLabel[] {
  const ring = [...labels].sort((a, b) => turn(-a.angle) - turn(-b.angle));
  const n = ring.length;
  const pairs: Array<[behind: number, front: number]> = [];
  for (const [i, a] of ring.entries())
    for (const [j, b] of ring.entries()) {
      if (j <= i) continue;
      if (a.left - OVERLAP_GAP_PX >= b.right || b.left - OVERLAP_GAP_PX >= a.right) continue;
      if (a.top >= b.bottom || b.top >= a.bottom) continue;
      pairs.push(turn(a.angle - b.angle) < Math.PI ? [i, j] : [j, i]);
    }
  let start = 0;
  let fewest = Number.POSITIVE_INFINITY;
  let widest = 0;
  for (const [s, first] of ring.entries()) {
    const at = (i: number) => (i - s + n) % n;
    const broken = pairs.filter(([behind, front]) => at(behind) > at(front)).length;
    const gap = turn((ring[(s + n - 1) % n] ?? first).angle - first.angle);
    if (broken > fewest || (broken === fewest && gap <= widest + SAME_GAP)) continue;
    start = s;
    fewest = broken;
    widest = gap;
  }
  return [...ring.slice(start), ...ring.slice(0, start)];
}

/**
 * The groups' stacking order, back to front: the center orbit (`HOME_GROUP`,
 * holding Scratch and built-in projects) sits above the other groups, and
 * between two other groups the later one stays in front.
 */
export function crewRingOrder(groups: readonly string[]): string[] {
  return [...groups.filter((id) => id !== HOME_GROUP), ...groups.filter((id) => id === HOME_GROUP)];
}

/**
 * Every label's place in the stack, back to front: unlit labels behind lit
 * ones (the captain's picked answer, so a dimmed label never covers the lit
 * one), then each ring in its own order with a later group in front of an
 * earlier one, and the label being read in front of all.
 */
export function crewLabelOrder(labels: readonly StackedLabel[], read: string | null): string[] {
  const rings = [...new Set(labels.map((label) => label.ring))].sort((a, b) => a - b);
  const order = [false, true].flatMap((lit) =>
    rings.flatMap((ring) =>
      ringOrder(labels.filter((label) => label.lit === lit && label.ring === ring)).map(
        (label) => label.id,
      ),
    ),
  );
  return read !== null && order.includes(read)
    ? [...order.filter((id) => id !== read), read]
    : order;
}

/** Fits labels inside the existing canvas without shifting their character.
 * The crowded formation scales the character, not the label's text.
 */
export function crewModelLabelPlacement(
  frame: Pick<CrewmateFrame, "x" | "y" | "size">,
  extent: number,
  scale: number,
  /** Half the crew canvas's width, px: the formation's square, or the window-wide scene's. */
  halfWidth: number = extent / 2,
) {
  return {
    x: extent / 2 + frame.x,
    y: extent / 2 + frame.y - frame.size * 0.4,
    width: Math.min(
      CREW_MODEL_LABEL.maxWidthPx,
      Math.max(1, (halfWidth - Math.abs(frame.x)) * 2 * scale - CREW_MODEL_LABEL.edgePx * 2),
    ),
  };
}
