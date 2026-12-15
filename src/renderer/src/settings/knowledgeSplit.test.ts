import { describe, expect, it } from "vitest";
import {
  clampKnowledgeListShare,
  clampKnowledgeListWidth,
  DEFAULT_KNOWLEDGE_LIST_SHARE,
  KNOWLEDGE_SPLIT_KEY_STEP_PX,
  KNOWLEDGE_SPLIT_STORAGE_KEY,
  knowledgeSplitCssValue,
  MIN_KNOWLEDGE_INSPECTOR_PX,
  MIN_KNOWLEDGE_LIST_PX,
  readKnowledgeSplit,
  stepKnowledgeSplit,
  writeKnowledgeSplit,
} from "./knowledgeSplit";

/**
 * The captain: "split go 3-9. allow adjustment" (docs/knowledge.md,
 * "Settings → Knowledge"). Owns the default 3:9 (25% / 75%) share, pane-width
 * bounds, keyboard stepping in LTR and RTL, CSS percentage formatting, and
 * persistence in window storage.
 */

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe("knowledgeSplit", () => {
  it("defaults to a 3-9 split (25% list, 75% inspector)", () => {
    expect(DEFAULT_KNOWLEDGE_LIST_SHARE).toBe(0.25);
    expect(knowledgeSplitCssValue(DEFAULT_KNOWLEDGE_LIST_SHARE)).toBe("25.0000%");
    expect(clampKnowledgeListWidth(1040 * DEFAULT_KNOWLEDGE_LIST_SHARE, 1040)).toBe(260);
  });

  it("clamps dragged widths so neither list nor inspector falls below its readable floor", () => {
    // At 1040 px body width: min list = 160 px, max list = 1040 - 280 = 760 px.
    expect(clampKnowledgeListWidth(80, 1040)).toBe(MIN_KNOWLEDGE_LIST_PX);
    expect(clampKnowledgeListWidth(900, 1040)).toBe(1040 - MIN_KNOWLEDGE_INSPECTOR_PX);
    expect(clampKnowledgeListWidth(420, 1040)).toBe(420);
    // At 720 px (the narrowest two-column page): min = 160 px, max = 440 px.
    expect(clampKnowledgeListWidth(100, 720)).toBe(160);
    expect(clampKnowledgeListWidth(600, 720)).toBe(440);
    // Degenerate or non-finite inputs never produce NaN or negative widths.
    expect(clampKnowledgeListWidth(Number.NaN, 1040)).toBe(260);
    expect(clampKnowledgeListWidth(300, 0)).toBe(0);
    expect(clampKnowledgeListShare(0.05, 1040)).toBeCloseTo(160 / 1040, 6);
    expect(clampKnowledgeListShare(0.95, 1040)).toBeCloseTo(760 / 1040, 6);
    expect(clampKnowledgeListShare(Number.NaN, 1040)).toBe(0.25);
  });

  it("steps the divider by arrow keys in LTR and RTL, jumps with Home/End, and resets on Enter", () => {
    const body = 1040;
    const stepRight = stepKnowledgeSplit(0.25, "ArrowRight", body, false);
    expect(stepRight).toEqual({
      share: (260 + KNOWLEDGE_SPLIT_KEY_STEP_PX) / body,
      reset: false,
    });
    const stepLeft = stepKnowledgeSplit(0.25, "ArrowLeft", body, false);
    expect(stepLeft).toEqual({
      share: (260 - KNOWLEDGE_SPLIT_KEY_STEP_PX) / body,
      reset: false,
    });

    // In RTL, the list starts on the right edge, so ArrowLeft widens the list and ArrowRight narrows it.
    expect(stepKnowledgeSplit(0.25, "ArrowLeft", body, true)).toEqual({
      share: (260 + KNOWLEDGE_SPLIT_KEY_STEP_PX) / body,
      reset: false,
    });
    expect(stepKnowledgeSplit(0.25, "ArrowRight", body, true)).toEqual({
      share: (260 - KNOWLEDGE_SPLIT_KEY_STEP_PX) / body,
      reset: false,
    });

    expect(stepKnowledgeSplit(0.4, "Home", body, false)).toEqual({
      share: MIN_KNOWLEDGE_LIST_PX / body,
      reset: false,
    });
    expect(stepKnowledgeSplit(0.4, "End", body, false)).toEqual({
      share: (body - MIN_KNOWLEDGE_INSPECTOR_PX) / body,
      reset: false,
    });
    expect(stepKnowledgeSplit(0.5, "Enter", body, false)).toEqual({
      share: 0.25,
      reset: true,
    });
    expect(stepKnowledgeSplit(0.25, "Tab", body, false)).toBeNull();
  });

  it("reads, writes and resets the split share in storage, falling back cleanly when unreadable", () => {
    const store = memoryStorage();
    expect(readKnowledgeSplit(store)).toBe(0.25);

    writeKnowledgeSplit(0.42156, store);
    expect(store.map.get(KNOWLEDGE_SPLIT_STORAGE_KEY)).toBe("0.4216");
    expect(readKnowledgeSplit(store)).toBe(0.4216);

    writeKnowledgeSplit(null, store);
    expect(store.map.has(KNOWLEDGE_SPLIT_STORAGE_KEY)).toBe(false);
    expect(readKnowledgeSplit(store)).toBe(0.25);

    // Out-of-range or corrupt stored values revert to the 3-9 default.
    expect(
      readKnowledgeSplit(memoryStorage({ [KNOWLEDGE_SPLIT_STORAGE_KEY]: "not-a-number" })),
    ).toBe(0.25);
    expect(readKnowledgeSplit(memoryStorage({ [KNOWLEDGE_SPLIT_STORAGE_KEY]: "0.01" }))).toBe(0.25);
    expect(readKnowledgeSplit(memoryStorage({ [KNOWLEDGE_SPLIT_STORAGE_KEY]: "0.99" }))).toBe(0.25);

    // Throwing storage never breaks reading or writing.
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(readKnowledgeSplit(broken)).toBe(0.25);
    expect(() => writeKnowledgeSplit(0.4, broken)).not.toThrow();
    expect(() => writeKnowledgeSplit(null, broken)).not.toThrow();
  });
});
