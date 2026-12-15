/**
 * The geometry of the fork's branching graph (ForkUpdatePart.tsx), in pixels
 * of the part's own width: upstream's dotted line runs along the top, the
 * fork's solid track leaves it at the base and always runs to the right edge,
 * and every point sits on one panel grid: the stem starts flush with the
 * left edge and the last point's dot, caption and column end flush with the
 * right.
 */

export type GraphAlign = "start" | "mid" | "end";

export type GraphLayout = {
  width: number;
  height: number;
  /** The rail upstream runs along, and the fork's own, from the top. */
  yUp: number;
  yFork: number;
  xStart: number;
  /** Where the fork leaves upstream's line, and where its curve ends. */
  xBranch: number;
  xCurveEnd: number;
  xRight: number;
  /** The wide Settings row spaces the graph out more than the 380 px notice. */
  wide: boolean;
  /** Each point's dot, and which edge of its column its words hang from. */
  xs: number[];
  aligns: GraphAlign[];
};

/** The Settings → Version row is 520 px, the notice's part about 348. */
const WIDE = 440;
const MIN_WIDTH = 260;
/** Space the right-most dot's outer ring needs inside the part's own edge. */
const RIGHT_INSET = 5;

export function graphLayout(rawWidth: number, points: 1 | 2 | 3, upstream: boolean): GraphLayout {
  const width = Math.max(MIN_WIDTH, Math.round(rawWidth));
  const wide = width >= WIDE;
  const xBranch = wide ? 46 : 34;
  const curveSpan = wide ? 44 : 36;
  const xCurveEnd = xBranch + curveSpan;
  const xRight = width - RIGHT_INSET;
  const first = xCurveEnd + (points === 3 ? (wide ? 18 : 12) : wide ? 22 : 16);
  const xs =
    points === 1
      ? [xRight]
      : points === 2
        ? [first, xRight]
        : [first, Math.round((first + xRight) / 2), xRight];
  const aligns: GraphAlign[] =
    points === 1 ? ["end"] : points === 2 ? ["start", "end"] : ["start", "mid", "end"];
  return {
    width,
    height: upstream ? 46 : 22,
    yUp: 10,
    yFork: upstream ? 36 : 10,
    xStart: 1,
    xBranch,
    xCurveEnd,
    xRight,
    wide,
    xs,
    aligns,
  };
}

/** The fork's curve off upstream's line, ending `span` pixels on and then running straight to `x2`. */
export function branchPath(x1: number, y1: number, x2: number, y2: number, span: number): string {
  const end = Math.min(x2, x1 + span);
  const dx = (end - x1) * 0.46;
  return `M ${x1} ${y1} C ${(x1 + dx).toFixed(1)} ${y1}, ${(end - dx).toFixed(1)} ${y2}, ${end} ${y2}${end < x2 ? ` L ${x2} ${y2}` : ""}`;
}

/** A merge of upstream into main: upstream's line down to the fork's track. */
export function mergePath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = (x2 - x1) * 0.42;
  return `M ${x1} ${y1} C ${(x1 + dx).toFixed(1)} ${y1}, ${(x2 - dx).toFixed(1)} ${y2}, ${x2} ${y2}`;
}

/** Where the upstream "+N" sits on its line, on one axis for one and two points and over Built for three. */
export function upstreamBadgeX(layout: GraphLayout, points: number, xSync: number | null): number {
  if (xSync !== null) return Math.round((xSync + layout.xRight) / 2);
  if (points === 3) return layout.xs[1] ?? layout.xRight;
  const start = layout.xCurveEnd + (layout.wide ? 22 : 16);
  return Math.round((start + layout.xRight) / 2);
}
