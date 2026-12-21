import { describe, expect, it } from "vitest";
import { type CrewColors, drawConstellation } from "./crewmate";
import { CrewOrbit } from "./orbit";
import { paintRingLine } from "./ringLine";

// The approved plan for the tilted rings, which gives every ring the line a
// program's parts circle on and eases it: "alpha easing .13 far to .30 near
// with no step", in short round-capped strokes.

const COLORS: CrewColors = {
  accent: [127, 220, 255],
  hot: [255, 162, 87],
  quiet: [148, 156, 168],
  bg: [5, 7, 13],
  boost: 1,
};

type Stroke = { alpha: number; length: number; y: number; cap: string };
/** A canvas context that keeps each line stroke painted on it: its light, length, height and cap. */
function recording(): { ctx: CanvasRenderingContext2D; strokes: Stroke[] } {
  const strokes: Stroke[] = [];
  let from = { x: 0, y: 0 };
  let line: { length: number; y: number } | null = null;
  const ctx = {
    strokeStyle: "",
    lineCap: "butt",
    save() {},
    restore() {},
    beginPath() {
      line = null;
    },
    moveTo(x: number, y: number) {
      from = { x, y };
    },
    lineTo(x: number, y: number) {
      line = { length: Math.hypot(x - from.x, y - from.y), y: (y + from.y) / 2 };
    },
    arc() {},
    fill() {},
    stroke() {
      if (!line) return;
      const alpha = Number(/([\d.]+)\)$/.exec(this.strokeStyle)?.[1]);
      strokes.push({ alpha, ...line, cap: this.lineCap });
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, strokes };
}

function expectEased(strokes: Stroke[]) {
  const lights = strokes.map(({ alpha }) => alpha);
  expect(Math.min(...lights)).toBeCloseTo(0.13, 2);
  expect(Math.max(...lights)).toBeCloseTo(0.3, 2);
  const steps = lights.map((light, i) => Math.abs(light - (lights.at(i - 1) ?? 0)));
  // Round 48 strokes the light changes by at most 0.085 * 2 pi / 48 from one to the next.
  expect(Math.max(...steps)).toBeLessThan(0.0112);
  expect(new Set(strokes.map(({ cap }) => cap))).toEqual(new Set(["round"]));
  const [nearest] = [...strokes].sort((a, b) => b.alpha - a.alpha);
  const [farthest] = [...strokes].sort((a, b) => a.alpha - b.alpha);
  expect(nearest?.y).toBeGreaterThan(farthest?.y ?? Number.NaN);
}

describe("a tilted ring's line", () => {
  it.each([
    ["a small window's group ring", { x: 0, y: 0, across: 103, down: 103 }, 0.6],
    ["the ring round the first mate, stretched", { x: 0, y: 0, across: 760, down: 430 }, 0.87],
  ])("brightens evenly from its far end to its near one: %s", (_, ring, scale) => {
    const { ctx, strokes } = recording();
    paintRingLine(ctx, ring, scale, COLORS);
    expectEased(strokes);
    // 5.2 px on screen is a program's own stroke; the tilt foreshortens some.
    expect(Math.max(...strokes.map(({ length }) => length * scale))).toBeLessThan(9);
  });

  it("eases a program's own ring the same way", () => {
    const model = new CrewOrbit(0, undefined, () => 0.5, "adaptive");
    for (const id of ["program", "part"]) model.spawn(id, "working", 0, true);
    model.settleBootRoster(0);
    model.setPrograms(
      [{ id: "program", state: "live", parts: [{ id: "part", state: "live" }] }],
      0,
    );
    const [program] = model.update(0, true).programs;
    if (!program) throw new Error("no program was drawn");
    const { ctx, strokes } = recording();
    drawConstellation(ctx, program, 0, 0, COLORS);
    expectEased(strokes);
  });
});
