import { type CrewMotion, crewMotionOf, DEFAULT_CREW_MOTION } from "@shared/preferences";
import { afterEach, describe, expect, it } from "vitest";
import { CLUSTER_LAYOUT, ComputerOrbits } from "./computers";
import { ringedFormationRadius, setCrewMotion } from "./crewMotion";
import { CrewOrbit, DEFAULT_ORBIT } from "./orbit";
import { onSeating, organizationRing, type SeatUnit, seatUnits } from "./projectSeats";
import { boundCamera, type CameraFrame, zoomCamera } from "./sceneCamera";
import { frameScene } from "./sceneFrame";

/**
 * The captain's ask: "gimme a panel to tweak infinitary's home animations.
 * orbit size, speed, etc etc", and the Home orbits panel they approved after
 * it: a speed for each orbit, a ring size for the first mate's ring and the
 * group rings, and how far the project ring stretches (docs/crew-orbits.md,
 * "Crew motion"), where 100 each is the app's own look.
 */
afterEach(() => setCrewMotion());

const motion = (parts: Partial<CrewMotion>) => setCrewMotion({ ...DEFAULT_CREW_MOTION, ...parts });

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

/** A ring of one working crewmate: the first mate's own, or a group's, which a projection carries to its seat. */
const ringOf = (kind: "first mate" | "group") =>
  new CrewOrbit(
    0,
    { ...DEFAULT_ORBIT },
    () => 0.5,
    "ring",
    kind === "group" ? (point) => point : undefined,
  );
/** The angle on the tilted ring, and the ring's radius, of a crewmate drawn at (x, y). */
const onTiltedRing = (c: { x: number; y: number } | undefined) => ({
  angle: Math.atan2((c?.y ?? 0) / DEFAULT_ORBIT.tilt, c?.x ?? 0),
  radius: Math.hypot((c?.y ?? 0) / DEFAULT_ORBIT.tilt, c?.x ?? 0),
});

describe("crew motion's speed", () => {
  /** Degrees `kind`'s ring turns in 3.2 s under `parts`, settled for 4 s first. */
  const turned = (kind: "first mate" | "group", parts: Partial<CrewMotion>) => {
    const model = ringOf(kind);
    model.spawn("a", "working", 0);
    const angleAt = (now: number) => onTiltedRing(model.update(now).crew[0]).angle;
    for (let t = 0; t < 4000; t += 16) model.update(t);
    const from = angleAt(4000);
    motion(parts);
    let to = from;
    for (let t = 4016; t <= 7200; t += 16) to = angleAt(t);
    const degrees = ((from - to) * 180) / Math.PI;
    return degrees - 360 * Math.round(degrees / 360);
  };

  // The ring turns once in 64 s: 18 degrees in 3.2 s at the app's own pace.
  it.each([
    { speed: 0, degrees: 0 },
    { speed: 50, degrees: 9 },
    { speed: 100, degrees: 18 },
  ])(
    "at $speed percent turns the first mate's ring $degrees degrees in 3.2 s, whatever the groups' speed",
    ({ speed, degrees }) => {
      expect(
        turned("first mate", { firstMateSpeed: speed, groupRingSpeed: 100 - speed }),
      ).toBeCloseTo(degrees, 0);
    },
  );

  it.each([
    { speed: 0, degrees: 0 },
    { speed: 50, degrees: 9 },
    { speed: 100, degrees: 18 },
  ])(
    "at $speed percent turns a group's ring $degrees degrees in 3.2 s, whatever the first mate's speed",
    ({ speed, degrees }) => {
      expect(turned("group", { groupRingSpeed: speed, firstMateSpeed: 100 - speed })).toBeCloseTo(
        degrees,
        0,
      );
    },
  );

  // The ring round the first mate rests (Kun's change the captain picked on
  // INF-589), so the project ring's speed turns the organizations' rings on it,
  // 2.625 degrees a second (projectSeats.ts).
  it("turns the organizations' rings on the project ring at its own speed, 0 holding every group where it stands", () => {
    const model = new ComputerOrbits(0, () => 0.5);
    const projects = ["website", "shop", "docs"];
    for (const project of projects) {
      model.setPlacement(`${project}-1`, null);
      model.spawn(`${project}-1`, "working", 0, true, "high");
    }
    model.settleBootRoster(0);
    model.setGrouping({
      grouping: "project",
      projects: [
        { id: "scratch", name: "Scratch", builtIn: true },
        ...projects.map((id) => ({
          id,
          name: id,
          builtIn: false,
          ...(id === "docs" ? {} : { organization: { id: "github.com/acme", name: "Acme" } }),
        })),
      ],
      projectOf: (id) => id.split("-")[0],
      focus: null,
    });
    model.setBox(1200, 800);
    let now = 0;
    const run = (forMs: number) => {
      for (const end = now + forMs; now < end; ) {
        now += 16;
        model.update(now);
      }
    };
    const seats = () =>
      new Map(model.clusters().map((cluster) => [cluster.id, { x: cluster.x, y: cluster.y }]));
    const moved = (from: ReturnType<typeof seats>) =>
      Math.max(
        ...[...seats()].map(([id, p]) => {
          const q = from.get(id);
          return q ? Math.hypot(p.x - q.x, p.y - q.y) : 0;
        }),
      );
    run(4000);
    const pace = (parts: Partial<CrewMotion>) => {
      motion(parts);
      const from = seats();
      run(3200);
      return moved(from);
    };
    const full = pace({ projectRingSpeed: 100, firstMateSpeed: 0, groupRingSpeed: 0 });
    expect(full).toBeGreaterThan(10);
    expect(pace({ projectRingSpeed: 0, firstMateSpeed: 100, groupRingSpeed: 100 })).toBe(0);
    expect(pace({ projectRingSpeed: 50 }) / full).toBeCloseTo(0.5, 1);
  });
});

describe("crew motion's ring size", () => {
  /** The radius a settled working crewmate stands at on `kind`'s ring under `parts`. */
  const radius = (kind: "first mate" | "group", parts: Partial<CrewMotion>) => {
    motion(parts);
    const model = ringOf(kind);
    model.spawn("a", "working", 0, true, "high");
    model.settleBootRoster(0);
    return onTiltedRing(model.update(0, true).crew[0]).radius;
  };

  it.each([
    { ring: 50, radius: DEFAULT_ORBIT.radius * 0.5 },
    { ring: 100, radius: DEFAULT_ORBIT.radius },
    { ring: 150, radius: DEFAULT_ORBIT.radius * 1.5 },
  ])(
    "at $ring percent stands the first mate's crew $radius px out, whatever the groups' ring size",
    ({ ring, radius: px }) => {
      expect(
        radius("first mate", { firstMateRingSize: ring, groupRingSize: 200 - ring }),
      ).toBeCloseTo(px, 6);
    },
  );

  it.each([
    { ring: 50, radius: DEFAULT_ORBIT.radius * 0.5 },
    { ring: 150, radius: DEFAULT_ORBIT.radius * 1.5 },
  ])(
    "at $ring percent stands a group's crew $radius px out on its own plane, whatever the first mate's",
    ({ ring, radius: px }) => {
      expect(radius("group", { groupRingSize: ring, firstMateRingSize: 200 - ring })).toBeCloseTo(
        px,
        6,
      );
    },
  );

  // projectSeats.test.ts's busy fleet and rooms, judged the same way on the
  // seating ring's plane: the first mate's ring and every group at their
  // largest, the project ring round and stretched.
  it.each([0, 1])(
    "keeps the project groups clear of one another and the first mate at the largest ring sizes, at stretch %i",
    (stretch) => {
      const most = crewMotionOf({ size: 100, firstMateRingSize: 150, groupRingSize: 150 });
      const radiusOf = (crew: number) =>
        ringedFormationRadius(crew, most.groupRingSize / 100) * CLUSTER_LAYOUT.sizeShare;
      const homeEdge =
        ringedFormationRadius(4, most.firstMateRingSize / 100) + CLUSTER_LAYOUT.glyphPx;
      const fleet: SeatUnit[] = [
        ...[8, 12, 4].map((crew, i) => ({ id: `before-${i}`, radius: radiusOf(crew) })),
        { id: "organization", radius: organizationRing([12, 4, 1].map(radiusOf)).reach },
        ...[19, 2, 2, 2, 1, 1].map((crew, i) => ({ id: `after-${i}`, radius: radiusOf(crew) })),
      ];
      const flat = ({ x, y }: { x: number; y: number }) => ({
        x: x * Math.cos(-0.42) + y * Math.sin(-0.42),
        y: (y * Math.cos(-0.42) - x * Math.sin(-0.42)) / Math.cos((42 * Math.PI) / 180),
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
          stretch,
        });
        for (let turn = 0; turn < 360; turn += 5) {
          const placed = fleet.map((unit) => ({
            ...unit,
            ...flat(
              onSeating(seating, (seating.angles.get(unit.id) ?? 0) + (turn * Math.PI) / 180),
            ),
          }));
          for (const [i, p] of placed.entries()) {
            expect(Math.hypot(p.x, p.y)).toBeGreaterThan(homeEdge + p.radius);
            for (const q of placed.slice(i + 1))
              expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(p.radius + q.radius);
          }
        }
      }
    },
  );
});

describe("crew motion's project ring stretch", () => {
  const fleet: SeatUnit[] = [6, 3, 2].map((crew, i) => ({
    id: `p${i}`,
    radius: ringedFormationRadius(crew, 1) * CLUSTER_LAYOUT.sizeShare,
  }));
  const room = (stretch: number) =>
    seatUnits(fleet, {
      homeEdge: 163,
      box: { width: 1600, height: 900 },
      layout: CLUSTER_LAYOUT,
      stretch,
    });

  it("keeps the packed ring round at 0, fills the room at 100, and goes halfway between at 50", () => {
    const round = room(0);
    const full = room(1);
    const half = room(0.5);
    expect(round.across).toBeCloseTo(round.down, 6);
    expect(full.across).toBeGreaterThan(round.across);
    expect(full.down).toBeGreaterThan(round.down);
    expect(half.across).toBeCloseTo((round.across + full.across) / 2, 6);
    expect(half.down).toBeCloseTo((round.down + full.down) / 2, 6);
    // Stretch moves the ring only: the scene's fit stays.
    expect(round.fit).toBe(full.fit);
  });
});

describe("a crew motion saved before each orbit had its own", () => {
  it("reads its one speed for every orbit, capped at 100, and drops its tilt", () => {
    expect(crewMotionOf({ size: 150, speed: 40, tilt: 50 })).toEqual({
      size: 150,
      firstMateSpeed: 40,
      firstMateRingSize: 100,
      projectRingSpeed: 40,
      projectRingStretch: 100,
      groupRingSpeed: 40,
      groupRingSize: 100,
    });
    expect(crewMotionOf({ size: 100, speed: 300 }).firstMateSpeed).toBe(100);
    expect(crewMotionOf({ size: 100, speed: 300, groupRingSpeed: 20 }).groupRingSpeed).toBe(20);
  });
});
