import { describe, expect, it } from "vitest";
import { sunRoom } from "./projectSuns";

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
