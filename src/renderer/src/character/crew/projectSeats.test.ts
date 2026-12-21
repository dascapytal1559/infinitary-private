import { describe, expect, it } from "vitest";
import { CLUSTER_LAYOUT } from "./computers";
import { formationRadius } from "./orbitalPlanes";
import { claimSlots, organizationRing, type SeatUnit, seatPages, seatUnits } from "./projectSeats";

// The captain's ask: "Instead of this needing two pages, I wonder if we can
// just scale things down and fit more objects on the screen", with every shape
// large enough to press and every label readable.

const radiusOf = (crew: number) => formationRadius(crew) * CLUSTER_LAYOUT.sizeShare;
/** The first mate's own edge with nobody on its ring. */
const HOME_EDGE = 163;
const roomOf = (width: number, height: number) => ({
  homeEdge: HOME_EDGE,
  aspect: width / height,
  box: { width, height },
  layout: CLUSTER_LAYOUT,
});
/** A busy fleet as it stood: the crew of each project, three of them one organization's. */
const ORGANIZATION = organizationRing([12, 4, 1].map(radiusOf)).reach;
const FLEET: SeatUnit[] = [
  ...[8, 12, 4].map((crew, i) => ({ id: `before-${i}`, radius: radiusOf(crew) })),
  { id: "organization", radius: ORGANIZATION },
  ...[19, 2, 2, 2, 1, 1].map((crew, i) => ({ id: `after-${i}`, radius: radiusOf(crew) })),
];
const seat = (units: SeatUnit[], width: number, height: number) =>
  seatUnits(units, claimSlots(units, new Map()), roomOf(width, height));

describe("the seats of a busy fleet", () => {
  it.each([
    [1635, 1164, 1],
    [1440, 676, 0.65],
    [1200, 576, 0.55],
  ])("fit one page of a %i by %i room at %f of their size or more", (width, height, share) => {
    expect(seatPages(FLEET, new Map(), roomOf(width, height))).toEqual([FLEET]);
    expect(seat(FLEET, width, height).fit).toBeGreaterThanOrEqual(share);
  });

  it("keep clear of each other and of the first mate when a small room makes them give way", () => {
    const { at } = seat(FLEET, 1200, 576);
    const placed = FLEET.map((unit) => ({ ...unit, ...(at.get(unit.id) ?? { x: 0, y: 0 }) }));
    for (const [i, p] of placed.entries()) {
      expect(Math.hypot(p.x, p.y)).toBeGreaterThan(HOME_EDGE + p.radius);
      for (const q of placed.slice(i + 1))
        expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(p.radius + q.radius);
    }
  });

  // The standing rule the captain set for project groups: one joining or
  // leaving moves the others no more than it needs.
  it("hold still in a crowded room when a one-crew project takes or leaves a free seat", () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, radius: radiusOf(1) }));
    const slots = claimSlots(nine, new Map());
    const small = roomOf(800, 480);
    const nineSeats = seatUnits(nine, slots, small);
    expect(nineSeats.fit).toBeLessThan(1);
    const ten = [...nine, { id: "tenth", radius: radiusOf(1) }];
    const tenSeats = seatUnits(ten, claimSlots(ten, slots), small);
    for (const { id } of nine) {
      const [was, now] = [nineSeats.at.get(id), tenSeats.at.get(id)];
      expect(Math.hypot((was?.x ?? 0) - (now?.x ?? 0), (was?.y ?? 0) - (now?.y ?? 0))).toBeLessThan(
        3,
      );
    }
  });

  it("go to another page past sixteen, however large the room", () => {
    const many = Array.from({ length: 17 }, (_, i) => ({ id: `p${i}`, radius: radiusOf(1) }));
    expect(seatPages(many, new Map(), roomOf(4000, 3000)).map((page) => page.length)).toEqual([
      16, 1,
    ]);
  });
});

describe("an organization's ring", () => {
  // The accepted plan's drawing: 26 px between two crews, the first at the top.
  it("stands its crews 26 px apart at their nearest, the first at the top", () => {
    const radii = [12, 4, 1].map(radiusOf);
    const { at } = organizationRing(radii);
    const clear = [
      [0, 1],
      [0, 2],
      [1, 2],
    ].map(([i = 0, j = 0]) => {
      const [p, q] = [at[i], at[j]];
      return (
        Math.hypot((p?.x ?? 0) - (q?.x ?? 0), (p?.y ?? 0) - (q?.y ?? 0)) -
        (radii[i] ?? 0) -
        (radii[j] ?? 0)
      );
    });
    expect(Math.min(...clear)).toBeCloseTo(26, 6);
    expect(at[0]?.x).toBeCloseTo(0, 6);
    expect(at[0]?.y).toBeLessThan(0);
  });
});
