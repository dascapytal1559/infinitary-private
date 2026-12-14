import { describe, expect, it } from "vitest";
import { cardPlacement, maximizedPlacement, requestPlacement } from "../../cards/cardGeometry";
import { threadPlacement } from "../../cards/threadGeometry";
import {
  columnBand,
  columnPlaces,
  columnStage,
  columnsOnScreen,
  filledCardColumn,
} from "./viewColumns";

// The side switches (the captain's ask: "turn off a side and reclaim the
// space, thereby allowing the cards to span more to the right") and the
// approved plan's rule while one is off: the card takes the window less each
// side still on, 16 px margins and the other columns, and nothing overlaps.
// Each rule is checked on every case up to the bounds named in it.

const WIDTHS = { from: 960, to: 4000 };
/** The switch pairs with at least one side off. */
const PAIRS = [
  { left: false, right: true },
  { left: true, right: false },
  { left: false, right: false },
];
/** The rail's width: `--rail-width`, max(300px, 20vw) (design/tokens/spacing.css). */
const rail = (windowWidth: number) => Math.max(300, 0.2 * windowWidth);

/** What the shell measures with a side off (app/shellLayout.ts). */
function layoutOf(windowWidth: number, pair: { left: boolean; right: boolean }) {
  const left = pair.left ? rail(windowWidth) : 0;
  const right = pair.right ? rail(windowWidth) : 0;
  return { windowWidth, left, right, railsWidth: left + right, fill: true as const };
}

describe("the card's room while a side is off", () => {
  it("fills the stage less its margins with the columns, at every width, pair and stack", () => {
    for (let width = WIDTHS.from; width <= WIDTHS.to; width++)
      for (const pair of PAIRS) {
        const layout = layoutOf(width, pair);
        const stage = width - (pair.left ? rail(width) : 0) - (pair.right ? rail(width) : 0);
        const band = columnBand(columnStage(layout));
        for (const count of [0, 1, 2, 3, 4])
          for (const conversation of [false, true]) {
            const views = columnsOnScreen({ band, count, conversation });
            if (!views) continue;
            const column = filledCardColumn(views, stage);
            const places = columnPlaces(views, column, column);
            const first = places[0];
            const last = places[places.length - 1];
            const at = `${width} ${JSON.stringify(pair)} ${views.join(" ")}`;
            expect((last?.left ?? 0) + (last?.width ?? 0) - (first?.left ?? 0), at).toBeCloseTo(
              stage - 32,
              6,
            );
            // A full-size card (1,040) always fits beside the other columns.
            expect(column, at).toBeGreaterThanOrEqual(1040);
            expect(places.find((place) => place.view === "stack")?.width, at).toBe(column);
          }
      }
  });

  it("gives a card alone, beside its thread, maximized or beside its page that whole stage", () => {
    for (let width = WIDTHS.from; width <= WIDTHS.to; width++)
      for (const pair of PAIRS) {
        const { railsWidth } = layoutOf(width, pair);
        const at = `${width} ${JSON.stringify(pair)}`;
        // A folded rail gives its room back, so the stage is then the window.
        const room = (folded: boolean) => (folded ? width : width - railsWidth) - 32;

        const lone = cardPlacement(width, railsWidth, { fill: true });
        expect(lone.card, at).toBe(room(lone.folded));

        const threaded = threadPlacement(width, railsWidth, Number.POSITIVE_INFINITY);
        expect(threaded.card + threaded.thread, at).toBe(room(threaded.folded));

        const big = maximizedPlacement(width, railsWidth, true);
        expect(big.card + big.thread, at).toBe(room(big.folded));

        const page = requestPlacement(width, railsWidth, { fill: true }, undefined);
        expect(page.page + page.column, at).toBe(room(page.folded));
      }
  });

  it("gives the plan's card widths on a 3,360 px window and a 1,728 px one", () => {
    const card = (width: number, pair: (typeof PAIRS)[number], count: number, convo: boolean) => {
      const layout = layoutOf(width, pair);
      const views = columnsOnScreen({
        band: columnBand(columnStage(layout)),
        count,
        conversation: convo,
      });
      return views
        ? filledCardColumn(views, width - layout.railsWidth)
        : cardPlacement(width, layout.railsWidth, { fill: true }).card;
    };
    // The captain's plan card: list beside the card, the right side off.
    expect(card(3360, { left: true, right: false }, 2, false)).toBe(2200);
    // The left side off, with the conversation beside the card.
    expect(card(3360, { left: false, right: true }, 1, true)).toBe(2080);
    // Both off: all three columns.
    expect(card(3360, { left: false, right: false }, 2, true)).toBe(2296);
    // A laptop with one side off holds one view.
    expect(Math.round(card(1728, { left: true, right: false }, 2, false))).toBe(1350);
  });

  it("stops at what the captain dragged the card to, and never under the drag's least", () => {
    for (let dragged = 300; dragged <= 3000; dragged += 10) {
      const { card } = cardPlacement(3360, 672, { fill: true, dragged });
      expect(card, `dragged ${dragged}`).toBe(Math.min(2656, Math.max(480, dragged)));
    }
  });
});
