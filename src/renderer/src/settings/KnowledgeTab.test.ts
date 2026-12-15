import { expect, it } from "vitest";
import { knowledgeAsk } from "../../../panels/knowledge/place";

/**
 * The captain: "lets add knowledge as a page in settings". The first mate and
 * the Knowledge panel point into the page by item (docs/knowledge.md,
 * "Settings → Knowledge"): a rule, a tab, or an entry at a revision.
 */
it("reads a rule, a tab and an entry at a revision from the item that points at them", () => {
  expect(knowledgeAsk("d:plain-words")).toEqual({
    direction: "plain-words",
    focus: "inspector",
    scope: "all",
  });
  expect(knowledgeAsk("tab:graph")).toEqual({ tab: "graph", scope: "all", focus: "pane" });
  expect(knowledgeAsk("entry:f-abc123@2")).toEqual({
    entry: "f-abc123",
    focus: "inspector",
    revision: 2,
  });
  expect(knowledgeAsk("entry:c-abc123")).toEqual({ entry: "c-abc123", focus: "inspector" });
});

it("opens nothing for an item that names no rule, tab or entry", () => {
  for (const item of ["tab:settings", "entry:f-abc123@0", "entry:x-abc123", "d:", "claim:f-abc123"])
    expect(knowledgeAsk(item)).toBeNull();
});
