import { describe, expect, it } from "vitest";
import { cardPlacement, cardWidthFor, openingCardWidth, shownWidth } from "./cardGeometry";

// INF-75, the captain, of a card that holds only text: "if the content insists
// on only being that wide, then the card should only be that wide".
const LONG = `<p>${"x".repeat(600)}</p>`;

describe("a text-only card's width", () => {
  it("is its text's where the host left it at default-wide", () => {
    expect(shownWidth({ body: LONG })).toBe("text");
    expect(shownWidth({ body: `<p>${"x".repeat(599)}</p>` })).toBeUndefined();
    expect(cardWidthFor({ width: "text" }, 1_600)).toBe(657);
  });

  it("leaves a short note, a drawing, a question, a picture card and an author's hint as they are", () => {
    expect(shownWidth({ width: "regular", body: "<p>Done.</p>" })).toBe("regular");
    expect(shownWidth({ width: "wide", body: LONG })).toBe("wide");
    expect(shownWidth({ body: `${LONG}<svg viewBox="0 0 1 1"></svg>` })).toBeUndefined();
    expect(shownWidth({ body: `${LONG}<label><input type="radio"> Yes</label>` })).toBeUndefined();
    expect(shownWidth({ body: LONG, pictures: [{}] })).toBeUndefined();
  });

  it("holds with a side of the window off, unless dragged, and widens to the saved opening size", () => {
    expect(cardWidthFor({ width: "text", fill: true }, 1_600)).toBe(657);
    expect(cardWidthFor({ width: "text", fill: true, dragged: 900 }, 1_600)).toBe(900);
    expect(openingCardWidth("text", "usual")).toBe("text");
    expect(openingCardWidth("text", "wide")).toBe("wide");
    expect(openingCardWidth("text", "full")).toBe("full");
  });

  it("yields to the docks as a default-wide card does, folding them only below a regular card", () => {
    expect(cardPlacement(1_200, 600, { width: "text" })).toEqual({ folded: false, card: 568 });
    expect(cardPlacement(1_100, 600, { width: "text" })).toEqual({ folded: true, card: 657 });
  });
});
