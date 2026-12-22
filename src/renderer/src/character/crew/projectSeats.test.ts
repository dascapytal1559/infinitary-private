import { describe, expect, it } from "vitest";
import { CLUSTER_LAYOUT } from "./computers";
import { formationRadius } from "./orbitalPlanes";
import {
  onRing,
  onSeating,
  organizationRing,
  type SeatUnit,
  seatPages,
  seatUnits,
} from "./projectSeats";

// The captain's ask: "Instead of this needing two pages, I wonder if we can
// just scale things down and fit more objects on the screen", with every shape
// large enough to press and every label readable.

const radiusOf = (crew: number) => formationRadius(crew) * CLUSTER_LAYOUT.sizeShare;
/** The first mate's own edge with nobody on its ring. */
const HOME_EDGE = 163;
const roomOf = (width: number, height: number) => ({
  homeEdge: HOME_EDGE,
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
  seatUnits(units, roomOf(width, height));

describe("the seats of a busy fleet", () => {
  it.each([
    [1635, 1164, 1],
    // The tilted ring keeps room for a whole turn of its widest group, so a
    // short window draws it smaller than the still ellipse it replaced.
    [1440, 676, 0.59],
    [1200, 576, 0.5],
  ])("fit a %i by %i room at %f of their size or more", (width, height, share) => {
    expect(seat(FLEET, width, height).fit).toBeGreaterThanOrEqual(share);
  });

  // The captain, on the ring round the first mate: "I would want a stretched
  // ring for The top level orbit" and "Stretched and still tilted." A whole
  // turn of it fills the room, less the clear air the scene keeps.
  it.each([
    [1635, 1164],
    [1800, 860],
    [700, 1000],
  ])("fill a %i by %i room over a whole turn", (width, height) => {
    const seating = seat(FLEET, width, height);
    const ends = Array.from({ length: 360 }, (_, degrees) =>
      onSeating(seating, (degrees * Math.PI) / 180),
    );
    // A group's crew circle on the same plane, which draws a circle 0.963 as wide and 0.791 as tall.
    const widest = Math.max(...FLEET.map((unit) => unit.radius));
    const across = Math.max(...ends.map(({ x }) => x)) + widest * 0.963;
    const down = Math.max(...ends.map(({ y }) => y)) + widest * 0.791;
    expect((across + 13 + 24) * seating.fit).toBeCloseTo(width / 2, 0);
    expect((down + 44) * seating.fit).toBeCloseTo(height / 2, 0);
  });

  // The goal of that plan: no icon touches another or the first mate over a
  // full turn. Clear is judged on the tilted plane, where a group is a circle.
  it.each([
    [1635, 1164],
    [1200, 576],
    [700, 1000],
  ])(
    "keep clear of each other and of the first mate over a whole turn in a %i by %i room",
    (width, height) => {
      const seating = seat(FLEET, width, height);
      const flat = ({ x, y }: { x: number; y: number }) => ({
        x: x * Math.cos(-0.42) + y * Math.sin(-0.42),
        y: (y * Math.cos(-0.42) - x * Math.sin(-0.42)) / Math.cos((42 * Math.PI) / 180),
      });
      for (let turn = 0; turn < 360; turn += 5) {
        const placed = FLEET.map((unit) => ({
          ...unit,
          ...flat(onSeating(seating, (seating.angles.get(unit.id) ?? 0) + (turn * Math.PI) / 180)),
        }));
        for (const [i, p] of placed.entries()) {
          expect(Math.hypot(p.x, p.y)).toBeGreaterThan(HOME_EDGE + p.radius);
          for (const q of placed.slice(i + 1))
            expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(p.radius + q.radius);
        }
      }
    },
  );

  // The captain, on INF-589's row 32: "let's just keep it simple and upstream",
  // whose crew animation shows five other computers a page.
  it("go to another page past five, however large the room", () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, radius: radiusOf(1) }));
    expect(seatPages(many).map((page) => page.length)).toEqual([5, 1]);
  });
});

describe("an organization's ring", () => {
  // The accepted plan's drawing: 26 px between two crews, the first at the
  // top; the plan for the tilted ring keeps "the middle icon clear", 28 px.
  it("stands its crews 26 px apart at their nearest, the first at the top, and 28 px clear of its middle", () => {
    expect(organizationRing([128, 75]).ring).toBe(156);
    const radii = [24, 12, 4, 1, 1, 1].map(radiusOf);
    const { ring, angles } = organizationRing(radii);
    // The accepted distance is along the crew's plane: laid flat, the ring is a circle.
    const at = angles.map((angle) => ({ x: ring * Math.cos(angle), y: ring * Math.sin(angle) }));
    const clear = at.flatMap((p, i) =>
      at
        .slice(0, i)
        .map((q, j) => Math.hypot(p.x - q.x, p.y - q.y) - (radii[i] ?? 0) - (radii[j] ?? 0)),
    );
    expect(Math.min(...clear)).toBeCloseTo(26, 6);
    expect(at[0]?.x).toBeCloseTo(0, 6);
    expect(at[0]?.y).toBeLessThan(0);
  });

  // The captain's ask: group projects drawn in "the upstream's orbit style",
  // the crew's own first plane: 42 degrees out of the screen, leaning -0.42 rad.
  it("lies on the crew's own tilted plane, nearest at the bottom", () => {
    const right = onRing(0, 100);
    expect(right.x).toBeCloseTo(91.31, 2);
    expect(right.y).toBeCloseTo(-40.78, 2);
    expect(right.near).toBe(0.5);
    const bottom = onRing(Math.PI / 2, 100);
    expect(bottom.x).toBeCloseTo(30.3, 1);
    expect(bottom.y).toBeCloseTo(67.86, 1);
    expect(bottom.near).toBe(1);
    expect(onRing(-Math.PI / 2, 100).near).toBe(0);
  });
});
