import { afterEach, expect, test, vi } from "vitest";
import { createSim, drawFrame, resolvePointerSetup } from "./firstmatePainter";
import { FirstmateMachine } from "./machine";
import { FM_STATES } from "./targets";

/** A 2D context that draws nothing and keeps every radius it is handed. */
function radiusContext(radii: number[]): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  const kept: Record<string | symbol, unknown> = {
    createRadialGradient: (
      _x0: number,
      _y0: number,
      r0: number,
      _x1: number,
      _y1: number,
      r1: number,
    ) => {
      radii.push(r0, r1);
      return gradient;
    },
    createLinearGradient: () => gradient,
    arc: (_x: number, _y: number, r: number) => radii.push(r),
    ellipse: (_x: number, _y: number, rx: number, ry: number) => radii.push(rx, ry),
  };
  return new Proxy(kept, {
    get: (target, key) => (key in target ? target[key] : () => undefined),
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("a first frame timed before the character was made takes no step backwards", () => {
  const radii: number[] = [];
  const ctx = radiusContext(radii);
  const canvas = () =>
    ({ width: 0, height: 0, getContext: () => ctx }) as unknown as HTMLCanvasElement;
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("document", { createElement: canvas });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const sim = createSim(300, canvas(), 0, 0);
  // A 3 s main-thread stall after createSim read the clock: the first frame's
  // time lags that reading, as Chromium's frame time lags a long task.
  const now = 100_000;
  sim.last = now + 3000;
  const machine = new FirstmateMachine(now);
  machine.requestEmote("greet", now);
  const snap = machine.update(now);
  expect(snap.state).toBe("greet");

  drawFrame(sim, canvas(), now, performance.now(), snap, 0, 0, resolvePointerSetup(true));

  const { idle, greet } = FM_STATES;
  expect(sim.cur.eyeScale).toBeGreaterThanOrEqual(Math.min(idle.eyeScale, greet.eyeScale));
  expect(sim.cur.eyeScale).toBeLessThanOrEqual(Math.max(idle.eyeScale, greet.eyeScale));
  expect(radii.length).toBeGreaterThan(0);
  expect(radii.filter((r) => r < 0)).toEqual([]);
});
