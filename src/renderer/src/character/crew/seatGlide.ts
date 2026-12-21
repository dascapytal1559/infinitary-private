import { Spring } from "../face";

/**
 * Where a group stands: px from the first mate's center, how near the viewer
 * its place on the ring is (0 the far end, 1 the near one), and the light its
 * crew keep there. Grouped by computer nothing is nearer than anything else:
 * a half and full light, which draw a crewmate as it is.
 */
export type Place = { x: number; y: number; near: number; light: number };
/** A group's place once the ring has turned for `turned` seconds. */
export type PlaceAt = (turned: number) => Place;

const AXES = ["x", "y", "near", "light"] as const;

/**
 * A seat that travels: it holds its exact place on a turning ring, and when
 * the place it is given changes - a group joins, the room is resized, the
 * grouping switches - it glides from the old one to the new one while both
 * keep turning. A spring toward a moving target would trail behind it.
 */
export class SeatGlide {
  private off = {
    x: new Spring(0, 0.7, 1),
    y: new Spring(0, 0.7, 1),
    near: new Spring(0, 0.7, 1),
    light: new Spring(0, 0.7, 1),
  };
  constructor(private at: PlaceAt) {}
  aim(at: PlaceAt, turned: number, dt: number, settled: boolean): void {
    const was = this.at(turned);
    const now = at(turned);
    this.at = at;
    for (const axis of AXES) {
      const off = this.off[axis];
      off.x += was[axis] - now[axis];
      if (settled) {
        off.x = 0;
        off.v = 0;
      } else if (dt > 0) off.step(0, dt);
    }
  }
  place(turned: number): Place {
    const { x, y, near, light } = this.at(turned);
    const { off } = this;
    return {
      x: x + off.x.x,
      y: y + off.y.x,
      near: near + off.near.x,
      light: light + off.light.x,
    };
  }
}
