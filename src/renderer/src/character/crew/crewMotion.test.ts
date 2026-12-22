import { crewMotionSchema } from "@shared/preferences";
import { afterEach, describe, expect, it } from "vitest";
import { CLUSTER_LAYOUT } from "./computers";
import { lean, ringSquash, setCrewMotion } from "./crewMotion";
import { CrewOrbit, DEFAULT_ORBIT } from "./orbit";
import { formationRadius, projectPlane } from "./orbitalPlanes";
import { onSeating, organizationRing, type SeatUnit, seatUnits } from "./projectSeats";
import { boundCamera, type CameraFrame, zoomCamera } from "./sceneCamera";
import { frameScene } from "./sceneFrame";

/**
 * The captain's ask: "gimme a panel to tweak infinitary's home animations.
 * orbit size, speed, etc etc". The setting's three percents
 * (docs/crew-orbits.md, "Crew motion"), where 100 each is the app's own look.
 */
afterEach(() => setCrewMotion());

const motion = (size: number, speed: number, tilt: number) => setCrewMotion({ size, speed, tilt });

describe("crew motion's size", () => {
  // sceneFrame.test.ts's measured room: 960 px wide, both 300 px panels open,
  // where the app's own look fits the scene at 55% and slides it 65 px left.
  const height = (640 - 224) / 560;
  const reach = { left: (480 - 325) / height, right: (812 - 480) / height };
  const at = (size: number) =>
    frameScene({ width: 960, rails: { left: 300, right: 300 }, reach, heightFit: height, size });

  it("scales the scene's fit, and at 50% keeps the whole scene inside the room", () => {
    expect(at(2).scale).toBeCloseTo(1.1, 2);
    const half = at(0.5);
    expect(half.scale).toBeCloseTo(0.275, 3);
    const center = 480 + half.offset;
    expect(center - reach.left * half.scale).toBeGreaterThanOrEqual(300);
    expect(center + reach.right * half.scale).toBeLessThanOrEqual(660);
  });

  it("lets the camera rest larger than the scene's natural size without zooming it back", () => {
    const large: CameraFrame = {
      room: { left: 300, right: 660, top: 78, bottom: 494 },
      scene: { left: -210, right: 510, top: -280, bottom: 280 },
      rest: { x: 405, y: 286, scale: 1.1 },
    };
    expect(boundCamera(large, large.rest).scale).toBe(1.1);
    expect(zoomCamera(large, large.rest, 2, { x: 465, y: 286 }).scale).toBe(1.1);
  });
});

describe("crew motion's speed", () => {
  /** The ring angle of one working crewmate settled on the ring, read after `speed` from 4 s on. */
  const turnedFrom4s = (speed: number, forMs: number) => {
    const model = new CrewOrbit(0, { ...DEFAULT_ORBIT }, () => 0.5);
    model.spawn("a", "working", 0);
    const angleAt = (now: number) => {
      const c = model.update(now).crew[0];
      return Math.atan2((c?.y ?? 0) / DEFAULT_ORBIT.tilt, c?.x ?? 0);
    };
    for (let t = 0; t < 4000; t += 16) model.update(t);
    const from = angleAt(4000);
    motion(100, speed, 100);
    let to = from;
    for (let t = 4016; t <= 4000 + forMs; t += 16) to = angleAt(t);
    const degrees = ((from - to) * 180) / Math.PI;
    return degrees - 360 * Math.round(degrees / 360);
  };

  // The ring turns once in 64 s: 18 degrees in 3.2 s at the app's own pace.
  it.each([
    { speed: 0, degrees: 0 },
    { speed: 100, degrees: 18 },
    { speed: 200, degrees: 36 },
  ])("at $speed percent turns the ring $degrees degrees in 3.2 s", ({ speed, degrees }) => {
    expect(turnedFrom4s(speed, 3200)).toBeCloseTo(degrees, 0);
  });
});

describe("crew motion's tilt", () => {
  // The first crowded orbit leans 42 degrees: a point a quarter turn round a
  // 100 px orbit lies cos(42°) = 74.3 px from the middle at the app's own look.
  const quarter = () => {
    const { x, y } = projectPlane(0, Math.PI / 2, 100);
    return Math.hypot(x, y);
  };

  it("opens each orbit face-on at 0% and leans it half as far again at 150%, never past 80 degrees", () => {
    expect(quarter()).toBeCloseTo(74.3, 1);
    motion(100, 100, 0);
    expect(quarter()).toBeCloseTo(100, 1);
    expect(ringSquash(DEFAULT_ORBIT.tilt)).toBeCloseTo(1, 6);
    motion(100, 100, 150);
    // 1.5 × 42° = 63°, cos 0.454; the ring's 1.5 × 54.5° passes the cap, cos(80°) = 0.174.
    expect(quarter()).toBeCloseTo(45.4, 1);
    expect(ringSquash(DEFAULT_ORBIT.tilt)).toBeCloseTo(0.174, 3);
  });

  // projectSeats.test.ts's busy fleet and rooms, judged the same way on the
  // seating ring's plane, at the most tilt the setting takes. Past 150% the
  // groups overlap: by 7.6 px at 155% and 126 px at 200%.
  it("keeps the project groups clear of one another and the first mate at its most tilt", () => {
    const most = crewMotionSchema.shape.tilt.maxValue ?? Number.POSITIVE_INFINITY;
    motion(100, 100, most);
    const radiusOf = (crew: number) => formationRadius(crew) * CLUSTER_LAYOUT.sizeShare;
    const homeEdge = 163;
    const fleet: SeatUnit[] = [
      ...[8, 12, 4].map((crew, i) => ({ id: `before-${i}`, radius: radiusOf(crew) })),
      { id: "organization", radius: organizationRing([12, 4, 1].map(radiusOf)).reach },
      ...[19, 2, 2, 2, 1, 1].map((crew, i) => ({ id: `after-${i}`, radius: radiusOf(crew) })),
    ];
    const squash = Math.cos(lean((42 * Math.PI) / 180));
    const flat = ({ x, y }: { x: number; y: number }) => ({
      x: x * Math.cos(-0.42) + y * Math.sin(-0.42),
      y: (y * Math.cos(-0.42) - x * Math.sin(-0.42)) / squash,
    });
    for (const [width, height] of [
      [1635, 1164],
      [1200, 576],
      [700, 1000],
    ] as const) {
      const seating = seatUnits(fleet, {
        homeEdge,
        box: { width, height },
        layout: CLUSTER_LAYOUT,
      });
      for (let turn = 0; turn < 360; turn += 5) {
        const placed = fleet.map((unit) => ({
          ...unit,
          ...flat(onSeating(seating, (seating.angles.get(unit.id) ?? 0) + (turn * Math.PI) / 180)),
        }));
        for (const [i, p] of placed.entries()) {
          expect(Math.hypot(p.x, p.y)).toBeGreaterThan(homeEdge + p.radius);
          for (const q of placed.slice(i + 1))
            expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(p.radius + q.radius);
        }
      }
    }
  });
});
