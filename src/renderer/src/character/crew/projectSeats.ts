import type { CLUSTER_LAYOUT } from "./computers";
import { DEFAULT_ORBIT } from "./orbit";
import { formationRadius } from "./orbitalPlanes";

/**
 * Where the groups sit while the crew are grouped by project
 * (docs/crew-orbits.md, "Project seats"): how many seats a page holds, which
 * slot of the ellipse each takes and how far out the ellipse stands. Pure.
 */

type Layout = typeof CLUSTER_LAYOUT;
export type Point = { x: number; y: number };
/** One seat on the ellipse: a project's group, or an organization's whole ring of them. */
export type SeatUnit = { id: string; radius: number };
/** The room the stage has, px. */
export type SeatBox = { width: number; height: number };

/** The most seats one page holds, whatever the room. */
export const SEATS_PER_PAGE = 16;
/** A page goes past eight seats only while the scene keeps at least this share of its size. */
export const CROWDED_PAGE = {
  past: 8,
  /**
   * Names keep their size while the scene shrinks, and much below this the
   * names of a project's own crew cover each other.
   */
  minFit: 0.5,
} as const;

/**
 * The slots, degrees of the ellipse's parametric angle (0 is right, 90 is
 * down), by how many the page needs. Each list keeps the order of sides of
 * the one before it, so a ninth or a thirteenth seat turns the others by at
 * most a step and takes none across the first mate.
 */
const SLOTS = [
  [0, 180, 45, 225, 135, 315, 90, 270],
  [0, 180, 30, 210, 150, 330, 90, 270, 60, 240, 120, 300],
  [0, 180, 45, 225, 135, 315, 90, 270, 67.5, 247.5, 112.5, 292.5, 22.5, 202.5, 157.5, 337.5],
] as const;

/** Between two crews in an organization's ring, scene px. */
const ORGANIZATION_GAP_PX = 26;

/**
 * The small ring an organization's crews share, the first at the top: how far
 * each center stands from the middle, how far the whole reaches, how far
 * straight down it does, and each center. The smallest on which no two crews
 * come closer than the gap; one crew alone sits in the middle.
 */
export function organizationRing(radii: readonly number[]): {
  ring: number;
  reach: number;
  below: number;
  at: Point[];
} {
  const n = radii.length;
  let ring = 0;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const apart = (radii[i] ?? 0) + (radii[j] ?? 0) + ORGANIZATION_GAP_PX;
      ring = Math.max(ring, apart / (2 * Math.sin((Math.PI * Math.min(j - i, n - j + i)) / n)));
    }
  const at = radii.map((_, i) => {
    const angle = ((i / n) * 2 - 0.5) * Math.PI;
    return { x: ring * Math.cos(angle), y: ring * Math.sin(angle) };
  });
  return {
    ring,
    reach: ring + Math.max(0, ...radii),
    below: Math.max(ring, ...at.map(({ y }, i) => y + (radii[i] ?? 0))),
    at,
  };
}

/**
 * Each unit's slot: the one it holds in `kept`, claimed in the units' order,
 * else the first free one. One already here so keeps its slot ahead of one
 * come from a later page that finds it taken.
 */
export function claimSlots(
  units: readonly SeatUnit[],
  kept: ReadonlyMap<string, number>,
): Map<string, number> {
  const slots = new Map<string, number>();
  const taken = new Set<number>();
  for (const { id } of units) {
    const slot = kept.get(id);
    if (slot === undefined || taken.has(slot)) continue;
    taken.add(slot);
    slots.set(id, slot);
  }
  for (const { id } of units) {
    if (slots.has(id)) continue;
    let slot = 0;
    while (taken.has(slot)) slot++;
    taken.add(slot);
    slots.set(id, slot);
  }
  return slots;
}

/** The seats of one page: the ellipse's half axes, each unit's center, and the share of its size the scene keeps. */
type Seating = { a: number; b: number; at: Map<string, Point>; fit: number };
/** What a seating is worked out from besides its units. */
export type SeatRoom = {
  /** The home formation's edge, which every seat clears, px. */
  homeEdge: number;
  /** The ellipse's width over its height. */
  aspect: number;
  /** Null before the stage has measured itself: then nothing shrinks. */
  box: SeatBox | null;
  layout: Layout;
};

/** Sweeps of `giveWay`: past these a ring still too tight counts as too small. */
const SWEEPS = 60;
/** How near a gap counts as kept, scene px. */
const CLOSE_PX = 0.5;
const HALVINGS = 14;

/**
 * Where each unit of one page sits. On its slot, on the smallest ellipse of
 * the box's shape that keeps every gap, while the scene fits the room at its
 * full size. When that ellipse would shrink the scene, seats next to a wide
 * unit give way along the ring instead, and only as far as the smaller ellipse
 * needs: fixed slots keep a one-crew project as much room as a whole
 * organization, so the ring would shrink round empty stretches. An empty slot
 * keeps a one-crew project's room, so one joining or leaving turns nobody.
 */
export function seatUnits(
  units: readonly SeatUnit[],
  slots: ReadonlyMap<string, number>,
  { homeEdge, aspect, box, layout }: SeatRoom,
  pager = 0,
): Seating {
  // The highest slot held, not the count, picks the list: one leaving then turns nobody.
  const highest = Math.max(0, ...units.map(({ id }) => slots.get(id) ?? 0));
  const list = SLOTS.find((angles) => highest < angles.length) ?? SLOTS[2];
  const held = new Map(units.map((unit) => [slots.get(unit.id) ?? 0, unit]));
  const ring = list
    .map((degrees, slot) => ({
      id: held.get(slot)?.id,
      radius: held.get(slot)?.radius ?? formationRadius(1) * layout.sizeShare,
      angle: (degrees * Math.PI) / 180,
    }))
    .sort((p, q) => p.angle - q.angle);
  const slotted = ring.map(({ angle }) => angle);
  const point = (k: number, angle: number): Point => ({
    x: k * aspect * Math.cos(angle),
    y: k * Math.sin(angle),
  });
  const gap = layout.gapPx + layout.stackPx;
  const apart = (i: number, j: number) => (ring[i]?.radius ?? 0) + (ring[j]?.radius ?? 0) + gap;
  const off = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);

  let slotK = 0;
  slotted.forEach((angle, i) => {
    if (!ring[i]?.id) return;
    const p = point(1, angle);
    slotK = Math.max(
      slotK,
      (homeEdge + layout.gapPx + (ring[i]?.radius ?? 0)) / Math.hypot(p.x, p.y),
    );
    for (let j = 0; j < i; j++)
      if (ring[j]?.id) slotK = Math.max(slotK, apart(i, j) / off(p, point(1, slotted[j] ?? 0)));
  });

  /** The angles nearest the slots that keep every gap on an ellipse `k` high, or null when it is too small. */
  const giveWay = (k: number): number[] | null => {
    const angles = [...slotted];
    const n = angles.length;
    for (let sweep = 0; sweep < SWEEPS; sweep++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const p = angles[i] ?? 0;
        const q = angles[j] ?? 0;
        const short = apart(i, j) - off(point(k, p), point(k, q));
        if (short <= CLOSE_PX / 2) continue;
        moved = true;
        const middle = (p + q + (j === 0 ? 2 * Math.PI : 0)) / 2;
        const perRadian = k * Math.hypot(aspect * Math.sin(middle), Math.cos(middle));
        angles[i] = p - short / perRadian / 2;
        angles[j] = q + short / perRadian / 2;
      }
      if (!moved) break;
    }
    const at = angles.map((angle) => point(k, angle));
    const kept = at.every(
      (p, i) =>
        (!ring[i]?.id ||
          Math.hypot(p.x, p.y) + CLOSE_PX >= homeEdge + layout.gapPx + (ring[i]?.radius ?? 0)) &&
        at.slice(0, i).every((q, j) => off(p, q) + CLOSE_PX >= apart(i, j)),
    );
    return kept ? angles : null;
  };
  /** The share of its size the scene keeps, as `frameScene` fits it. */
  const fitOf = (k: number, angles: readonly number[]): number => {
    if (!box) return 1;
    let left = homeEdge;
    let right = homeEdge;
    let half = homeEdge;
    angles.forEach((angle, i) => {
      if (!ring[i]?.id) return;
      const { x, y } = point(k, angle);
      const radius = ring[i]?.radius ?? 0;
      const across = radius * (1 + DEFAULT_ORBIT.idleOffset) + layout.glyphPx + layout.sideMarginPx;
      left = Math.max(left, across - x);
      right = Math.max(right, across + x);
      half = Math.max(half, Math.abs(y) + radius + layout.endMarginPx);
    });
    return Math.min(1, box.width / (left + right), box.height / (2 * (half + pager)));
  };

  let best = { k: slotK, angles: slotted, fit: fitOf(slotK, slotted) };
  if (best.fit < 1) {
    let small = 0;
    let large = slotK;
    for (let n = 0; n < HALVINGS; n++) {
      const k = (small + large) / 2;
      const angles = giveWay(k);
      if (!angles) {
        small = k;
        continue;
      }
      const fit = fitOf(k, angles);
      if (fit >= best.fit) best = { k, angles, fit };
      // Full size reached: no seat gives way further than that takes.
      if (fit >= 1) small = k;
      else large = k;
    }
  }
  return {
    a: best.k * aspect,
    b: best.k,
    at: new Map(
      ring.flatMap(({ id }, i) =>
        id === undefined ? [] : [[id, point(best.k, best.angles[i] ?? 0)] as const],
      ),
    ),
    fit: best.fit,
  };
}

/**
 * The units of each page, in order. A page takes as many as fit its rules:
 * up to eight while the scene keeps `minFit` of its size, below which a seat
 * would leave the window, and up to sixteen while it keeps
 * `CROWDED_PAGE.minFit`. Before the stage has measured its room, only the
 * count bounds a page.
 */
export function seatPages(
  units: readonly SeatUnit[],
  kept: ReadonlyMap<string, number>,
  room: SeatRoom,
): SeatUnit[][] {
  const take = (from: number, pager: number): SeatUnit[] => {
    for (let n = Math.min(SEATS_PER_PAGE, units.length - from); n > 1; n--) {
      const page = units.slice(from, from + n);
      const floor = n > CROWDED_PAGE.past ? CROWDED_PAGE.minFit : room.layout.minFit;
      if (seatUnits(page, claimSlots(page, kept), room, pager).fit >= floor) return page;
    }
    return units.slice(from, from + 1);
  };
  const whole = take(0, 0);
  if (whole.length === units.length) return [whole];
  // The page controls take room of their own once there is a second page.
  const pages: SeatUnit[][] = [];
  for (let from = 0; from < units.length; ) {
    const page = take(from, room.layout.pagerPx);
    pages.push(page);
    from += page.length;
  }
  return pages;
}
