import { describe, expect, it } from "vitest";
import { directionOf } from "./taskDirection";

/** INF-1174: the newest progress note that says anything about direction wins. */
const said = (at: number, direction?: string | null) => ({
  kind: "progress",
  at,
  data: direction === undefined ? {} : { direction },
});

describe("directionOf", () => {
  it.each([
    ["no note says", [said(1)], null],
    ["one names a note", [said(1, "first"), said(2)], "first"],
    ["a newer one replaces it", [said(2, "second"), said(1, "first")], "second"],
    ["a newer one takes it away", [said(1, "first"), said(2, null)], null],
    [
      "a folded stretch keeps the time of what it folded",
      [
        said(2, "second"),
        { kind: "compacted", at: 9, data: { direction: "first", directionAt: 1 } },
      ],
      "second",
    ],
  ])("when %s", (_name, timeline, id) => {
    expect(directionOf(timeline)).toBe(id);
  });
});
