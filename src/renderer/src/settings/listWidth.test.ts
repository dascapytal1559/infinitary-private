import { expect, it } from "vitest";
import {
  clampListWidth,
  LIST_WIDTH_KEY,
  readListWidth,
  stepListWidth,
  writeListWidth,
} from "./listWidth";

/**
 * The captain: "allow list width to be draggable", and the plan they approved
 * for it: 284 px at first, the list never under 240 px nor the open entry
 * under 360 px, 16 px an arrow, one width for every list page
 * (docs/renderer.md, "List pages").
 */

it("keeps both sides readable, the list first where there is room for neither", () => {
  expect(clampListWidth(284, 1000)).toBe(284);
  expect(clampListWidth(900, 1000)).toBe(640);
  expect(clampListWidth(100, 1000)).toBe(240);
  expect(clampListWidth(284, 560)).toBe(240);
});

it("moves the edge the way the arrow points, whichever side the list is on", () => {
  expect(stepListWidth(284, "ArrowRight", 1000, false)).toBe(300);
  expect(stepListWidth(284, "ArrowLeft", 1000, false)).toBe(268);
  expect(stepListWidth(284, "ArrowRight", 1000, true)).toBe(268);
  expect(stepListWidth(284, "ArrowLeft", 1000, true)).toBe(300);
  expect(stepListWidth(630, "ArrowRight", 1000, false)).toBe(640);
  expect(stepListWidth(400, "Home", 1000, false)).toBe(240);
  expect(stepListWidth(400, "End", 1000, false)).toBe(640);
  expect(stepListWidth(400, "Enter", 1000, false)).toBeNull();
  expect(stepListWidth(400, "Tab", 1000, false)).toBeUndefined();
});

it("reads the first width until one is kept, after it is given back, and past a value it cannot use", () => {
  const kept = new Map<string, string>();
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
  expect(readListWidth(storage)).toBe(284);
  writeListWidth(411.6, storage);
  expect(readListWidth(storage)).toBe(412);
  writeListWidth(null, storage);
  expect(readListWidth(storage)).toBe(284);
  kept.set(LIST_WIDTH_KEY, "wide");
  expect(readListWidth(storage)).toBe(284);
});
