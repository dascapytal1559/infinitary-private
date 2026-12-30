import type { ModelSlotsView } from "@shared/modelSlots";
import { describe, expect, it } from "vitest";
import { MODEL_DRAWS } from "./modelPresses";

const view: ModelSlotsView = {
  models: [],
  byName: [],
  usingDefaults: false,
  levelReasoning: { premium: "xhigh", high: "high", medium: "medium", low: "low" },
};

describe("a press on the Models board", () => {
  // The fork's effort for a level (FORK.md): its control draws only while the
  // view names the level's effort, so no press may drop it until the answer.
  it("keeps each level's effort drawn while a model moves between levels", () => {
    const drawn = MODEL_DRAWS.membership("codex/gpt-6-sol", "high", true)(view);
    expect(drawn.levelReasoning).toEqual({
      premium: "xhigh",
      high: "high",
      medium: "medium",
      low: "low",
    });
  });

  it("draws the level's picked effort at once, and leaves a return to the built-in one to the home", () => {
    expect(MODEL_DRAWS.levelReasoning("low", "medium")(view).levelReasoning).toEqual({
      premium: "xhigh",
      high: "high",
      medium: "medium",
      low: "medium",
    });
    expect(MODEL_DRAWS.levelReasoning("low", null)(view)).toEqual(view);
  });
});
