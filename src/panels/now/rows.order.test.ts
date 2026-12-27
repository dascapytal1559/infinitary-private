import type { PanelTaskBoard, PanelTaskRow } from "@infinitary/contracts";
import { describe, expect, it } from "vitest";
import {
  listOrderOf,
  newestFirstGroupsOf,
  type PanelGroup,
  PHONE_NEWEST_FIRST,
  rowsOf,
} from "./rows";

/** The Tasks panel's Order choice (FORK.md, "Tasks order choice"), over the rows `rowsOf` lists. */

function task(overrides: Partial<PanelTaskRow> = {}): PanelTaskRow {
  return {
    id: "t1",
    key: "FI3-12",
    projectId: "proj-r1",
    parentId: null,
    kind: "work",
    title: "Ship the row chrome",
    goal: null,
    priority: 2,
    status: "active",
    activity: "idle",
    closedReason: null,
    startPolicy: "when-ready",
    flags: { blocked: false, held: false, needsYou: false, ready: true },
    blockedBy: [],
    children: { total: 0, closed: 0 },
    assignee: null,
    model: null,
    repo: null,
    outcomeSummary: null,
    waitingCardId: null,
    createdAt: 0,
    updatedAt: 1,
    startedAt: null,
    closedAt: null,
    ...overrides,
  };
}

function board(tasks: PanelTaskRow[]): PanelTaskBoard {
  const counts = { needsYou: 0, waitingOnYou: 0, open: 0, active: 1, doneRecent: 0 };
  const repo = { name: "firstmate-3000" };
  const project = { id: "proj-r1", key: "FI3", name: repo.name, repo, archived: false, counts };
  return { seq: 1, at: 1, projects: [project], tasks };
}

const noFilter = { query: "", projectId: null };

// INF-839, the captain's pick "An Order choice in the Group tasks menu: one
// choice for every list", Queued included, Newest first to start; the
// phones keep INF-665's "Queued keeps the start order".
describe("the Order choice", () => {
  const open = { status: "open" as const, activity: null };
  const waiting = (id: string, key: string, createdAt: number) =>
    task({ id, key, createdAt, waitingCardId: `card-${id}` });
  const ordered = board([
    waiting("w1", "FI3-40", 1),
    waiting("w2", "FI3-41", 2),
    task({ ...open, id: "q1", key: "FI3-42", createdAt: 3 }),
    task({ ...open, id: "q2", key: "FI3-43", createdAt: 4 }),
    task({ ...open, id: "b1", key: "FI3-44", createdAt: 5, startPolicy: "on-request" }),
    task({ ...open, id: "b2", key: "FI3-45", createdAt: 6, startPolicy: "on-request" }),
    task({ id: "p", key: "FI3-46", createdAt: 7 }),
    task({ id: "p1", key: "FI3-47", createdAt: 8, parentId: "p" }),
    task({ id: "p2", key: "FI3-48", createdAt: 9, parentId: "p" }),
    task({ id: "n", key: "FI3-49", createdAt: 10 }),
  ]);
  const keysUnder = (newestFirst: Parameters<typeof rowsOf>[2]) => {
    const rows = rowsOf(ordered, noFilter, newestFirst);
    return (group: PanelGroup) => rows.get(group)?.map((row) => row.task.key);
  };

  it("starts at Newest first: four groups' top rows newest filed first, parts oldest first", () => {
    const keys = keysUnder(newestFirstGroupsOf(listOrderOf(undefined)));
    expect(keys("waiting")).toEqual(["FI3-41", "FI3-40"]);
    expect(keys("queued")).toEqual(["FI3-43", "FI3-42"]);
    expect(keys("backlog")).toEqual(["FI3-45", "FI3-44"]);
    expect(keys("working")).toEqual(["FI3-49", "FI3-46", "FI3-47", "FI3-48"]);
  });

  it("lists every group oldest filed first under Oldest first", () => {
    const keys = keysUnder(newestFirstGroupsOf(listOrderOf("oldest")));
    expect(keys("waiting")).toEqual(["FI3-40", "FI3-41"]);
    expect(keys("queued")).toEqual(["FI3-42", "FI3-43"]);
    expect(keys("backlog")).toEqual(["FI3-44", "FI3-45"]);
    expect(keys("working")).toEqual(["FI3-46", "FI3-47", "FI3-48", "FI3-49"]);
  });

  it("keeps Queued oldest first in the phones' order", () => {
    const keys = keysUnder(PHONE_NEWEST_FIRST);
    expect(keys("waiting")).toEqual(["FI3-41", "FI3-40"]);
    expect(keys("queued")).toEqual(["FI3-42", "FI3-43"]);
    expect(keys("backlog")).toEqual(["FI3-45", "FI3-44"]);
  });
});
