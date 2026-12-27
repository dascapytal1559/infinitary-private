import type { ModelSlotsView } from "@shared/modelSlots";
import type { QuotaProviderView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { withSpentRows } from "./spentSlotRows";

/**
 * The person's ask for exceptions: a rule's model that is out of allowance
 * says so on its row (docs/knowledge.md, "Exceptions").
 */

const NOW = Date.parse("2026-12-01T10:00:00Z");
const RESET = NOW + 3_600_000;

const reading = (accountId: string, percentRemaining: number): QuotaProviderView => ({
  provider: "claude",
  label: "Claude",
  accountId,
  status: "ok",
  stale: false,
  windows: [
    {
      id: "five_hour",
      label: "5h",
      percentRemaining,
      resetsAtMs: RESET,
      windowSeconds: 5 * 3600,
    },
  ],
});

const view: ModelSlotsView = {
  usingDefaults: false,
  byName: [],
  models: [
    {
      provider: "anthropic-claude",
      providerLabel: "Claude",
      id: "claude-opus-5-6",
      label: "Claude Opus 5.6",
      slots: ["high"],
    },
  ],
};

const spentOf = (providers: QuotaProviderView[]) =>
  withSpentRows(view, { providers }, NOW).models[0]?.spent;

describe("withSpentRows", () => {
  it("marks a model spent on every account that serves it, with when that ends", () => {
    expect(spentOf([reading("a", 0), reading("b", 0)])).toEqual({ resetsAt: RESET });
  });

  it("leaves a model one account still serves unmarked", () => {
    expect(spentOf([reading("a", 0), reading("b", 40)])).toBeUndefined();
  });
});
