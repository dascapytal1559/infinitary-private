import type { CLUSTER_LAYOUT } from "./computers";
import { CROWDED_PLANES, GROWING_RING, projectPlane } from "./orbitalPlanes";

/**
 * Where the groups sit while the crew are grouped by project
 * (docs/crew-orbits.md, "Project seats"): every ring lies on the crew's own
 * first plane, how far out it stands, how its seats share it, how far it is
 * stretched to fill the room and how many seats a page holds. Pure.
 */

type Layout = typeof CLUSTER_LAYOUT;
/** One seat on the ring round the first mate: a project's group, or an organization's whole ring of them. */
export type SeatUnit = { id: string; radius: number };
/** The room the stage has, px. */
export type SeatBox = { width: number; height: number };

const DEG = Math.PI / 180;
/** The crew's first orbit turns this fast, degrees a second: once in four minutes. */
const FIRST_ORBIT_DEG_PER_SEC = 1.5;

/**
 * How far an organization's ring has turned after `turned` seconds of travel,
 * radians: faster than the crew's first orbit and the other way, by the crew
 * orbits' own rule for a ring inside another. The ring round the first mate
 * rests, since each project's sun on it is a button a person aims at.
 */
export const ringTurn = {
  group: (turned: number) =>
    turned * FIRST_ORBIT_DEG_PER_SEC * (1 + GROWING_RING.innerFasterShare) * DEG,
} as const;

/** The most seats one page holds By project: upstream's five other computers a page (`COMPUTERS_PER_PAGE` less the first mate), whatever the room. */
export const SEATS_PER_PAGE = 5;
/**
 * By computer and project, the ring round the first mate shrinks to hold
 * every seat on one page: up to `most`, and past `past` only while the scene
 * keeps `minFit` of its size.
 */
export const FITTED_PAGE = {
  most: 16,
  past: 8,
  /**
   * Names keep their size while the scene shrinks, and much below this the
   * names of a project's own crew cover each other.
   */
  minFit: 0.5,
} as const;

/** Between two crews in an organization's ring, and between the widest and the icon's seat in its middle, scene px. */
const ORGANIZATION_GAP_PX = 26;
const ORGANIZATION_MIDDLE_PX = 28;

/** How far a circle of radius 1 on the plane reaches across and up or down the screen. */
export const RING_REACH = (() => {
  const { node, inclination } = CROWDED_PLANES[0];
  const flat = Math.cos(inclination * DEG);
  return {
    x: Math.hypot(Math.cos(node), flat * Math.sin(node)),
    y: Math.hypot(Math.sin(node), flat * Math.cos(node)),
  };
})();

/** The point at `angle` on a ring round its own middle, and how near the viewer it is: 0 the far end, 1 the near one. */
export function onRing(angle: number, radius: number): { x: number; y: number; near: number } {
  const { x, y } = projectPlane(0, angle, radius);
  return { x, y, near: (1 + Math.sin(angle)) / 2 };
}

const HALVINGS = 50;

/**
 * The smallest ring on which neighbours `radii` wide keep `gap`, never
 * smaller than `clear`, and each one's angle on it: the first at the top, the
 * others after it in order, the room to spare shared evenly.
 */
function pack(
  radii: readonly number[],
  gap: number,
  clear: number,
): { ring: number; angles: number[] } {
  const n = radii.length;
  if (n < 2) return { ring: clear, angles: radii.map(() => -Math.PI / 2) };
  const apart = radii.map((radius, i) => radius + (radii[(i + 1) % n] ?? 0) + gap);
  const steps = (ring: number) => apart.map((d) => 2 * Math.asin(Math.min(1, d / (2 * ring))));
  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
  let small = Math.max(clear, ...apart.map((d) => d / 2));
  let ring = small;
  if (sum(steps(small)) > 2 * Math.PI) {
    // A chord is at least 2/pi of its arc, so the neighbours always fit a ring this size.
    ring = Math.max(small, sum(apart) / 4);
    for (let i = 0; i < HALVINGS; i++) {
      const middle = (small + ring) / 2;
      if (sum(steps(middle)) > 2 * Math.PI) small = middle;
      else ring = middle;
    }
  }
  const taken = steps(ring);
  const spare = (2 * Math.PI - sum(taken)) / n;
  let angle = -Math.PI / 2;
  const angles = taken.map((step) => {
    const at = angle;
    angle += step + spare;
    return at;
  });
  return { ring, angles };
}

/**
 * The ring an organization's crews share: how far each center stands from the
 * middle, how far the whole reaches along the plane, how far straight down the
 * screen it does over a whole turn, and each crew's angle. One crew alone sits
 * in the middle, unless `offMiddle` stands it at the top of a ring that keeps
 * the middle clear. `middle` is the room, px, kept between the middle and the
 * widest crew's orbit.
 */
export function organizationRing(
  radii: readonly number[],
  middle = ORGANIZATION_MIDDLE_PX,
  offMiddle = false,
): {
  ring: number;
  reach: number;
  below: number;
  angles: number[];
} {
  const widest = Math.max(0, ...radii);
  const { ring, angles } =
    radii.length < 2 && !offMiddle
      ? { ring: 0, angles: radii.map(() => 0) }
      : pack(radii, ORGANIZATION_GAP_PX, widest + middle);
  const reach = ring + widest;
  return { ring, reach, below: reach * RING_REACH.y, angles };
}

/** One page's seats on the ring round the first mate. */
export type Seating = {
  /** The ring's radius across and up and down the screen, px: the packed ring's, each stretched to fill the room. */
  across: number;
  down: number;
  /** Each unit's angle on the ring. */
  angles: Map<string, number>;
  /** The share of its size the scene keeps. */
  fit: number;
  /** How far the scene reaches at any angle round the ring, clear air included, px. */
  halfWidth: number;
  halfHeight: number;
};
/** What a seating is worked out from besides its units. */
export type SeatRoom = {
  /** The home formation's edge, which every seat clears, px. */
  homeEdge: number;
  /** Null before the stage has measured itself: then nothing shrinks or stretches. */
  box: SeatBox | null;
  layout: Layout;
  /**
   * How far the ring stretches into the room, 0 to 1: 0 keeps the packed
   * ring round, 1 fills the room (crew motion's project ring stretch,
   * ./crewMotion.ts). Missing is 1.
   */
  stretch?: number;
  /**
   * Room kept each side of the ring beyond its own clear air, scene px: by
   * computer and project, the other computers' wings. Missing is none.
   */
  aside?: number;
};

/**
 * Where each unit of one page sits: in order round one ring on the crew's
 * plane. The scene's fit counts the reach of the whole ring, so it never zooms
 * while a group glides round it to a new seat; then the ring alone stretches, across and up and down,
 * `stretch` of the way into the room that is left, and the groups on it keep
 * their shape.
 */
export function seatUnits(
  units: readonly SeatUnit[],
  { homeEdge, box, layout, stretch = 1, aside = 0 }: SeatRoom,
  pager = 0,
): Seating {
  const radii = units.map((unit) => unit.radius);
  const widest = Math.max(0, ...radii);
  const { ring, angles } = pack(
    radii,
    layout.gapPx + layout.stackPx,
    homeEdge + layout.gapPx + widest,
  );
  const beside = widest * RING_REACH.x + layout.glyphPx + layout.sideMarginPx + aside;
  const under = widest * RING_REACH.y + layout.endMarginPx + pager;
  const x = ring * RING_REACH.x;
  const y = ring * RING_REACH.y;
  const fit = box ? Math.min(1, box.width / 2 / (x + beside), box.height / 2 / (y + under)) : 1;
  const drawn = Math.max(layout.minFit, fit);
  const halfWidth = Math.max(x + beside, box ? box.width / 2 / drawn : 0);
  const halfHeight = Math.max(y + under, box ? box.height / 2 / drawn : 0);
  // The room never leaves less than the packed ring, so each axis only grows.
  const into = (room: number) => ring + (room - ring) * stretch;
  return {
    across: into((ring * (halfWidth - beside)) / x),
    down: into((ring * (halfHeight - under)) / y),
    angles: new Map(units.map((unit, i) => [unit.id, angles[i] ?? 0])),
    fit,
    halfWidth,
    halfHeight,
  };
}

/** The point at `angle` on a seating's ring, from the first mate's center. */
export function onSeating(
  { across, down }: Pick<Seating, "across" | "down">,
  angle: number,
): { x: number; y: number; near: number } {
  const { x, y, near } = onRing(angle, 1);
  return { x: x * across, y: y * down, near };
}

/** The units of each page, in order, `SEATS_PER_PAGE` to a page. */
export function seatPages(units: readonly SeatUnit[]): SeatUnit[][] {
  const pages: SeatUnit[][] = [];
  for (let from = 0; from < units.length; from += SEATS_PER_PAGE)
    pages.push(units.slice(from, from + SEATS_PER_PAGE));
  return pages;
}

/**
 * The units of each page of the ring round the first mate By computer and
 * project, in order. A page takes as many as fit: up to `FITTED_PAGE.past`
 * while the scene keeps the layout's `minFit` of its size, below which a seat
 * would leave the window, and up to `FITTED_PAGE.most` while it keeps
 * `FITTED_PAGE.minFit`. Before the stage has measured its room, only the
 * count bounds a page.
 */
export function fittedPages<Unit extends SeatUnit>(
  units: readonly Unit[],
  room: SeatRoom,
): Unit[][] {
  const take = (from: number, pager: number): Unit[] => {
    for (let n = Math.min(FITTED_PAGE.most, units.length - from); n > 1; n--) {
      const page = units.slice(from, from + n);
      const floor = n > FITTED_PAGE.past ? FITTED_PAGE.minFit : room.layout.minFit;
      if (seatUnits(page, room, pager).fit >= floor) return page;
    }
    return units.slice(from, from + 1);
  };
  const whole = take(0, 0);
  if (whole.length === units.length) return [whole];
  // The page controls take room of their own once there is a second page.
  const pages: Unit[][] = [];
  for (let from = 0; from < units.length; ) {
    const page = take(from, room.layout.pagerPx);
    pages.push(page);
    from += page.length;
  }
  return pages;
}
