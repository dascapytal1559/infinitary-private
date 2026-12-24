import { expect, it } from "vitest";
import { organizationNameDrop, organizationNameOffset } from "./organizationMarks";
import { RING_REACH } from "./projectSeats";

// The captain chose a 30 px icon in place of the group's name, and the plan
// keeps the name's rule for it: in the ring's middle with 14 px clear each
// side, else 36 px under the crews (docs/crew-orbits.md, "Project groups").
it("keeps a group's icon in a ring too small for its name", () => {
  const ring = { ring: 60, below: 100 };
  expect(organizationNameDrop(ring, 110, 1)).toBe(136);
  expect(organizationNameDrop(ring, 30, 1)).toBe(0);
  expect(organizationNameDrop(ring, 30, 0.48)).toBe(84);
});

// INF-897's approved plan: a computer's picture and name stay clear, so in its
// wing a name too wide for the ring stands beside the ring, never under it.
it("stands a wing's name beside its ring when the ring has no room for it", () => {
  const mark = { ring: 60, reach: 90, below: 100, beside: -1 as const };
  expect(organizationNameOffset(mark, 110, 1)).toEqual({ x: -(90 * RING_REACH.x + 69), y: 0 });
  expect(organizationNameOffset(mark, 30, 1)).toEqual({ x: 0, y: 0 });
});
