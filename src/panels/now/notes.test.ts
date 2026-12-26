import type { PanelTaskBoard } from "@infinitary/contracts";
import { describe, expect, it } from "vitest";
import { gatheredNavGroupsOf, notesOf, onRail } from "./rows";

// The ask for a Notes section under Waiting on you, narrowed by search and project focus.
describe("notesOf", () => {
  const note = (
    cardId: string,
    createdAt: number,
    key: string,
    projectId: string,
    title: string,
  ) => ({
    cardId,
    createdAt,
    key,
    projectId,
    title,
  });
  const board: PanelTaskBoard = {
    seq: 1,
    at: 1,
    tasks: [],
    projects: [],
    notes: [
      note("older", 1, "FI3-12", "proj-r1", "The nightly checks passed"),
      note("mate", 3, "", "", "The release notes are ready"),
      note("other", 2, "WEB-4", "proj-r2", "Pricing page shipped"),
    ],
  };
  const ids = (filter: Parameters<typeof notesOf>[1], order?: Parameters<typeof notesOf>[2]) =>
    notesOf(board, filter, order).map((row) => row.cardId);

  it("lists newest first, or oldest first by the Order choice", () => {
    expect(ids({ projectId: null, query: "" })).toEqual(["mate", "other", "older"]);
    expect(ids({ projectId: null, query: "" }, "oldest")).toEqual(["older", "other", "mate"]);
  });

  it("keeps a note about no project under a project focus", () => {
    expect(ids({ query: "", projectId: "proj-r1" })).toEqual(["mate", "older"]);
  });

  it("narrows by title, task key and First mate", () => {
    expect(ids({ projectId: null, query: "nightly" })).toEqual(["older"]);
    expect(ids({ projectId: null, query: "web-4" })).toEqual(["other"]);
    expect(ids({ projectId: null, query: "first mate" })).toEqual(["mate"]);
  });

  it("stays its own group above Done when rows are grouped by tag or priority", () => {
    const listed = (["waiting", "notes", "landed"] as const).map((group) => ({
      group,
      open: true,
      collapsible: true,
      taskIds: [],
    }));
    expect(gatheredNavGroupsOf(listed, [], () => true).map(({ group }) => group)).toEqual([
      "notes",
      "landed",
    ]);
  });

  it("puts the panel on the rail when only a note is open", () => {
    expect(onRail(board)).toBe(true);
    expect(onRail({ ...board, notes: [] })).toBe(false);
  });
});
