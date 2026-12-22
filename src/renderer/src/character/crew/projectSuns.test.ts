import { describe, expect, it } from "vitest";
import type { CrewColors } from "./crewmate";
import { paintTwinArcs, sunRoom, twinsOf } from "./projectSuns";

// INF-219's approved plan: a name is cut at "150 px or the available gap", so
// two names on one row never cover each other.
describe("the room a project's name has", () => {
  const seat = (projectId: string, x: number, y: number) => ({ projectId, x, y });
  const website = seat("website", -300, 0);
  const shop = seat("shop", -180, 10);
  const studio = seat("studio", -270, 200);

  it("is the distance to the nearest group on the same row", () => {
    expect(sunRoom(website, [website, shop, studio])).toBe(120);
    expect(sunRoom(shop, [website, shop, studio])).toBe(120);
  });

  it("is unbounded with no group on the same row", () => {
    expect(sunRoom(studio, [website, shop, studio])).toBeUndefined();
  });
});

// INF-675's Design C: "Hovering a project sun lights its twin on other
// computers and draws a faint arc."
describe("the arc between a project's suns on two computers", () => {
  const home = { projectId: "website", group: "project:website", x: -120, y: 40 };
  const studio = {
    projectId: "website",
    group: `project:${JSON.stringify(["website", "studio"])}`,
    x: 360,
    y: -20,
  };
  const shop = { projectId: "shop", group: "project:shop", x: 60, y: -90 };

  it("joins a rested project's suns only while it has one on two computers", () => {
    expect(twinsOf([home, studio, shop], "website")).toBe("website");
    expect(twinsOf([home, studio, shop], "shop")).toBeUndefined();
    expect(twinsOf([home, studio, shop], null)).toBeUndefined();
  });

  it("draws one dashed curve from the first sun to the other, bowed above the line between them", () => {
    const calls: Array<[string, number[]]> = [];
    const ctx = new Proxy(
      { lineWidth: 0, strokeStyle: "" },
      {
        get: (target, key) =>
          key in target
            ? target[key as keyof typeof target]
            : (...args: number[]) => calls.push([String(key), args]),
        set: (target, key, value) => Reflect.set(target, key, value),
      },
    ) as unknown as CanvasRenderingContext2D;
    const colors = { accent: [56, 189, 248], hot: [249, 115, 22], boost: 1 } satisfies CrewColors;
    paintTwinArcs(ctx, [home, studio, shop], "website", 500, 300, 0.5, colors);
    const drawn = calls.filter(([name]) => ["moveTo", "quadraticCurveTo"].includes(name));
    expect(drawn.map(([name]) => name)).toEqual(["moveTo", "quadraticCurveTo"]);
    expect(drawn[0]?.[1]).toEqual([500 - 120, 300 + 40]);
    const [, [, controlY, endX, endY] = []] = drawn[1] ?? [];
    expect([endX, endY]).toEqual([500 + 360, 300 - 20]);
    expect(controlY).toBeLessThan(300 + (40 - 20) / 2);
    const [dash = []] = (calls.find(([name]) => name === "setLineDash")?.[1] ?? []) as unknown as [
      number[]?,
    ];
    expect(dash.length).toBeGreaterThan(0);
  });
});
