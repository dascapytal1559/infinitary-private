import { describe, expect, it } from "vitest";
import { cardPlacement } from "../../cards/cardGeometry";
import { columnBand, columnPlaces, columnsOnScreen } from "./viewColumns";

// INF-210's fix, the captain's ask there: "Something definitely broke in our
// build as it relates to widths when we switched off one of the sides".
// A side switched off gives its room to the stage and nothing else: a card
// keeps the width its size gives it and the columns beside it keep theirs.
// The windows are the ones INF-210 compared, and the values are what upstream
// gives the same window with both sides on.

/** The rail's width: `--rail-width`, max(300px, 20vw) (design/tokens/spacing.css). */
const rail = (windowWidth: number) => Math.max(300, 0.2 * windowWidth);

describe("the cards and columns while a side is off", () => {
  it("gives every size its own width, with the rail still on expanded or collapsed", () => {
    for (const windowWidth of [1728, 2560])
      for (const railsWidth of [rail(windowWidth), 0]) {
        const at = `${windowWidth} px with ${railsWidth} px of rail`;
        expect(cardPlacement(windowWidth, railsWidth, { width: "regular" }).card, at).toBe(560);
        expect(cardPlacement(windowWidth, railsWidth, {}).card, at).toBe(800);
        expect(cardPlacement(windowWidth, railsWidth, { width: "wide" }).card, at).toBe(800);
        expect(cardPlacement(windowWidth, railsWidth, { width: "full" }).card, at).toBe(1040);
      }
  });

  it("keeps the list column at 1,728 px when the panels on the side still on are collapsed", () => {
    // INF-210: with the right side off the stage lost its list column to a 346 px phantom rail.
    expect(columnBand(1728)).toBe(2);
    expect(columnsOnScreen({ band: columnBand(1728), count: 2, conversation: false })).toEqual([
      "list",
      "stack",
    ]);
    // A card's column stays a Full card wide however much room the stage has.
    const places = columnPlaces(["list", "stack"], 5000);
    expect(places.find((place) => place.view === "stack")?.width).toBe(1040);
  });
});
