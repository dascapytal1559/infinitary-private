import { afterEach, describe, expect, it, vi } from "vitest";
import { cardPlacement } from "../../cards/cardGeometry";
import { readShellLayout } from "../shellLayout";
import { useShellStore } from "../store";
import { entryView } from "./entryView";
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

/** A card of plain text of 600 characters or more, which the host leaves at no stored width. */
const LONG_PLAIN = {
  id: "long",
  title: "A long plain note",
  body: `<p>${"A plain sentence of text. ".repeat(30)}</p>`,
  author: "firstmate",
  meta: "firstmate",
  priority: 50,
  status: "ready",
  createdAt: 1,
  actions: [],
} as unknown as Parameters<typeof entryView>[0];

describe("the window's reading with a side off", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    useShellStore.setState({ leftSide: true, rightSide: true });
  });

  /** The window as the stylesheet leaves it: both rails ask `rail` px, the left one expanded. */
  function read(windowWidth: number, off: { leftSide: boolean; rightSide: boolean }) {
    const asks: Record<string, string> = {
      "--rail-docked-left": `${rail(windowWidth)}px`,
      "--rail-docked-right": `${rail(windowWidth)}px`,
    };
    vi.stubGlobal("window", { innerWidth: windowWidth });
    vi.stubGlobal("document", { documentElement: {} });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (name: string) => asks[name] }));
    useShellStore.setState(off);
    return readShellLayout();
  }

  it("asks nothing for the side that is off and adds the two asks, not their larger twice", () => {
    expect(read(1728, { leftSide: true, rightSide: false })).toMatchObject({
      left: rail(1728),
      right: 0,
      railsWidth: rail(1728),
    });
    expect(read(1728, { leftSide: true, rightSide: true }).railsWidth).toBe(2 * rail(1728));
  });

  it("leaves a long plain-text card at 800 px and a full card at 1,040 px, whichever side is off", () => {
    for (const off of [
      { leftSide: false, rightSide: true },
      { leftSide: true, rightSide: false },
      { leftSide: false, rightSide: false },
    ])
      for (const windowWidth of [1728, 2560]) {
        const layout = read(windowWidth, off);
        const facts = {
          layout,
          threads: {},
          closedThreadIds: [],
          cardDrags: {},
          defaultCardSize: "usual",
        } as unknown as Parameters<typeof entryView>[2];
        const at = `${windowWidth} px ${JSON.stringify(off)}`;
        expect(entryView(LONG_PLAIN, null, facts).card, at).toBe(800);
        expect(entryView({ ...LONG_PLAIN, width: "full" }, null, facts).card, at).toBe(1040);
      }
  });
});
