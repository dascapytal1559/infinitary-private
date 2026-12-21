import { describe, expect, it } from "vitest";
import { HOME_COMPUTER } from "./computers";
import type { CrewColors } from "./crewmate";
import { crewHit } from "./hover";
import type { CrewmateFrame, OrbitFrame, ProgramFrame } from "./orbitFrame";
import { type Layer, paintFrame } from "./paintFrame";
import { inFrontOf } from "./projectSuns";

// The captain's ask: "animation zindex ordering: make scratch workers (orbits
// in center) sit above other projects", and their later choice to draw it on
// the two crew canvases alone: at rest Scratch comes last on each canvas, and
// only depth decides which canvas a shape is on.

const COLORS: CrewColors = {
  accent: [127, 220, 255],
  hot: [255, 162, 87],
  quiet: [148, 156, 168],
  bg: [5, 7, 13],
  boost: 1,
};

function crewmate(
  id: string,
  computerId: string,
  x: number,
  depth: number,
  extra: Partial<CrewmateFrame> = {},
): CrewmateFrame {
  return {
    id,
    computerId,
    status: "idle",
    phase: "orbiting",
    leaveMode: null,
    x,
    y: 0,
    depth,
    size: 25,
    alpha: 1,
    unfold: 1,
    spark: 0,
    trail: [],
    work: 0,
    spin: 0,
    nudge: 0,
    flash: 0,
    flicker: 0,
    seed: 1,
    ...extra,
  };
}

function program(id: string, computerId: string, x: number, depth: number): ProgramFrame {
  return {
    id,
    computerId,
    x,
    y: 0,
    depth,
    alpha: 1,
    lit: 0,
    gem: 0.5,
    spin: 0,
    nodes: [],
    rings: [],
  };
}

/** A recording 2D canvas context capturing the x coordinate of each painted arc/moveTo. */
function recordingLayer(name: string, log: Array<{ layer: string; x: number }>): Layer {
  const ctx = {
    clearRect: () => {},
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: (x: number) => {
      log.push({ layer: name, x: Math.round(x) });
    },
    lineTo: () => {},
    arc: (x: number) => {
      log.push({ layer: name, x: Math.round(x) });
    },
    stroke: () => {},
    fill: () => {},
    fillRect: () => {},
    setLineDash: () => {},
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
  } as unknown as CanvasRenderingContext2D;
  return { canvas: {} as HTMLCanvasElement, ctx };
}

function baseFrame(patch: Partial<OrbitFrame>): OrbitFrame {
  return {
    crew: [],
    orbits: [],
    packets: [],
    formation: "planes",
    planeBlend: 1,
    ringRadius: 180,
    ringTilt: 0.58,
    travel: 1,
    count: 0,
    working: 0,
    idle: 0,
    links: [],
    programs: [],
    ...patch,
  };
}

describe("paintFrame z-order", () => {
  it("puts every group's far shapes on far and near shapes on near, each in the frame's order, Scratch last", () => {
    const log: Array<{ layer: string; x: number }> = [];
    const far = recordingLayer("far", log);
    const near = recordingLayer("near", log);

    // Distinct x offsets from center (cx = 500) so each painted mark identifies itself.
    const frame = baseFrame({
      clustered: true,
      crew: [
        // The order the stage hands over: other groups, then the center orbit, far to near in each.
        crewmate("other-far", "project:shop", -300, 0.2),
        crewmate("other-near", "project:shop", -150, 0.8),
        crewmate("scratch-far", HOME_COMPUTER, 150, 0.1),
        crewmate("scratch-near", HOME_COMPUTER, 300, 0.9),
      ],
      programs: [
        program("prog-other-far", "project:shop", -350, 0.2),
        program("prog-other-near", "project:shop", -200, 0.8),
        program("prog-scratch-far", HOME_COMPUTER, 200, 0.1),
        program("prog-scratch-near", HOME_COMPUTER, 350, 0.9),
      ],
    });

    paintFrame(
      near,
      far,
      { width: 1000, height: 600 },
      frame,
      COLORS,
      0,
      null,
      null,
      null,
      null,
      1,
    );

    const bucket = (x: number): string => {
      if (Math.abs(x - 150) < 25) return "prog-other-far";
      if (Math.abs(x - 200) < 25) return "other-far";
      if (Math.abs(x - 300) < 25) return "prog-other-near";
      if (Math.abs(x - 350) < 25) return "other-near";
      if (Math.abs(x - 650) < 25) return "scratch-far";
      if (Math.abs(x - 700) < 25) return "prog-scratch-far";
      if (Math.abs(x - 800) < 25) return "scratch-near";
      if (Math.abs(x - 850) < 25) return "prog-scratch-near";
      return `other(${x})`;
    };

    const byLayer = (layer: string) => [
      ...new Set(log.filter((entry) => entry.layer === layer).map((entry) => bucket(entry.x))),
    ];

    expect(byLayer("far")).toEqual([
      "prog-other-far",
      "prog-scratch-far",
      "other-far",
      "scratch-far",
    ]);
    expect(byLayer("near")).toEqual([
      "prog-other-near",
      "prog-scratch-near",
      "other-near",
      "scratch-near",
    ]);
  });

  it("paints one group on the same two layers", () => {
    const log: Array<{ layer: string; x: number }> = [];
    const far = recordingLayer("far", log);
    const near = recordingLayer("near", log);

    const frame = baseFrame({
      crew: [
        crewmate("solo-far", HOME_COMPUTER, -100, 0.2),
        crewmate("solo-near", HOME_COMPUTER, 100, 0.8),
      ],
    });

    paintFrame(near, far, { width: 600, height: 600 }, frame, COLORS, 0, null, null, null, null, 1);

    const farXs = log.filter((entry) => entry.layer === "far").map((entry) => entry.x);
    const nearXs = log.filter((entry) => entry.layer === "near").map((entry) => entry.x);
    expect(farXs.length).toBeGreaterThan(0);
    expect(nearXs.length).toBeGreaterThan(0);
    expect(farXs.every((x) => Math.abs(x - 200) < 25)).toBe(true);
    expect(nearXs.every((x) => Math.abs(x - 400) < 25)).toBe(true);
  });
});

describe("center orbit hit-testing over other projects", () => {
  it("gives the pointer to a near-half crewmate over a project sun, and to the sun over any far-half one", () => {
    const sun = {} as Element;
    const marks = [
      crewmate("other-far", "project:shop", 0, 0.2),
      crewmate("other-near", "project:shop", 0, 0.8),
      crewmate("scratch-far", HOME_COMPUTER, 0, 0.1),
      crewmate("scratch-near", HOME_COMPUTER, 0, 0.9),
    ];
    expect(inFrontOf(sun, marks).map((m) => m.id)).toEqual(["other-near", "scratch-near"]);
  });

  it("prefers a center-orbit crewmate over another project's crewmate on a distance tie", () => {
    const otherNear = crewmate("other-near", "project:shop", 100, 0.9);
    const scratchFar = crewmate("scratch-far", HOME_COMPUTER, 100, 0.1);
    expect(crewHit([otherNear, scratchFar], 100, 0, 1)).toBe("scratch-far");
    expect(crewHit([scratchFar, otherNear], 100, 0, 1)).toBe("scratch-far");
  });
});
