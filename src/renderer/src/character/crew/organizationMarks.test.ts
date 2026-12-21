import { expect, it } from "vitest";
import { organizationNameDrop } from "./organizationMarks";

// The captain chose a 30 px icon in place of the group's name, and the plan
// keeps the name's rule for it: in the ring's middle with 14 px clear each
// side, else 36 px under the crews (docs/crew-orbits.md, "Project groups").
it("keeps a group's icon in a ring too small for its name", () => {
  const ring = { ring: 60, below: 100 };
  expect(organizationNameDrop(ring, 110, 1)).toBe(136);
  expect(organizationNameDrop(ring, 30, 1)).toBe(0);
  expect(organizationNameDrop(ring, 30, 0.48)).toBe(84);
});
