import { afterEach, describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { standingApproval } from "../../../tests/helpers/settleHarness";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import type { MergeAuthorization, TaskRecord } from "../storage/taskRecords";
import { seedProject } from "../workspace/seedProject";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";

// Intent: INF-1105's goal: "A change built on another task's approved version can be offered and
// merged once that version has merged, even while that task stays open after its merge (merge
// effect after: continue)."

const EARLIER = "9a4c7e1b3d5f8a2c6e0b4d7f1a3c5e8b0d2f4a6c";
const APPROVED = "0f3c9a1e4b7d2c6a8e5f1b3d9c7a2e4f6b8d0c1a";
const NEXT = "2c8f5b1d7e3a9c4f6b0d2e8a1c5f7b3d9e4a6c0f";
const LANDED = "e7d3b9f1a5c2e8d4b0f6a3c9e5d1b7f2a8c4e0d6";

let db: ReturnType<typeof freshDatabase> | undefined;
afterEach(() => db?.close());

/** The earlier part under way in the project, and later parts built on versions of it. */
function parts() {
  db = freshDatabase();
  seedProject(db, {
    id: "r1",
    name: "nimbus-api",
    path: "/fleet/nimbus-api",
    origin: "https://github.com/acme/nimbus-api.git",
    delivery: "queue-pr",
  });
  const tasks = new TaskService({ db, now: () => 1_000, strict: true });
  const working = { repoId: "r1", repoDir: "/fleet/nimbus-api", status: "running" } as const;
  const first = seedTask(tasks, {
    ...working,
    id: "first",
    title: "Read dates with a time zone",
    branch: "inf/first-part-a1b2",
  });
  const on = (id: string, task: TaskRecord, head: string, blockedBy = [task.id]) =>
    seedTask(tasks, {
      ...working,
      id,
      title: `Show the parsed dates, ${id}`,
      branch: `inf/${id}`,
      blockedBy,
      shape: {
        // Batched pull requests: the line holds the later part's merge behind the earlier part.
        delivery_ask: "queue-pr",
        kind: "implement",
        built_on: { task: task.key, branch: task.branch, head },
      },
    });
  const approve = (
    task: TaskRecord,
    approvedHead: string,
    more: Partial<MergeAuthorization> = {},
  ) =>
    seedDelivery(tasks, task.id, {
      mergeAuthorization: standingApproval({
        id: `approval-${approvedHead}`,
        approvedHead,
        target: {
          ...standingApproval().target,
          repoId: "r1",
          branch: task.branch,
          prNumber: undefined,
        },
        ...more,
      }),
    });
  /** The first part's merge as the host records it with `after: continue`: its approval spent, its task open. */
  const mergeAndContinue = (head: string) =>
    approve(first, head, { status: "consumed", receipt: { head, sha: LANDED, at: 3 } });
  const pullRequest = (prNumber: number) => seedDelivery(tasks, first.id, { prNumber });
  return { tasks, first, on, approve, mergeAndContinue, pullRequest };
}

describe("a part built on work that merged while its task stays open", () => {
  it("counts that work as merged whatever its task does next", () => {
    const { tasks, first, on, approve, mergeAndContinue } = parts();
    approve(first, APPROVED);
    const later = on("later", first, APPROVED);
    expect(tasks.graph.unmergedBuiltOn(later)).toMatchObject({ head: APPROVED });
    expect(tasks.graph.mergedUnder(later)).toBeUndefined();

    const merged = (when: string) => {
      expect(tasks.get(first.id)?.status, when).toBe("active");
      expect(tasks.graph.unmergedBuiltOn(later), when).toBeUndefined();
      expect(tasks.graph.mergedUnder(later), when).toEqual({ head: APPROVED, sha: LANDED });
      expect(tasks.graph.blockersHoldingClose(later.id), when).toEqual([]);
    };
    mergeAndContinue(APPROVED);
    merged("after the merge");
    approve(first, NEXT);
    merged("with its next version approved");
    approve(first, NEXT, { status: "revoked" });
    merged("with that approval withdrawn");
  });

  // The change record keeps a merged pull request apart once the branch names the next one
  // (INF-15132, `ChangeStore.keepEarlier`), away from the versions the branch pushed.
  it("counts it as merged once its task's next pull request is open", () => {
    const { tasks, first, on, approve, mergeAndContinue, pullRequest } = parts();
    pullRequest(31);
    approve(first, APPROVED);
    const later = on("later", first, APPROVED);
    mergeAndContinue(APPROVED);
    pullRequest(32);
    approve(first, NEXT);
    expect(tasks.changesFor(first.id).map((change) => change.handle?.number)).toEqual([32, 31]);
    expect(tasks.graph.mergedUnder(later)).toEqual({ head: APPROVED, sha: LANDED });
  });

  it("still waits on a version pushed after the one that merged, until that merges too", () => {
    const { tasks, first, on, approve, mergeAndContinue } = parts();
    approve(first, APPROVED);
    mergeAndContinue(APPROVED);
    approve(first, NEXT);
    const later = on("later", first, NEXT);
    expect(tasks.graph.unmergedBuiltOn(later)).toMatchObject({ head: NEXT });

    mergeAndContinue(NEXT);
    expect(tasks.graph.unmergedBuiltOn(later)).toBeUndefined();
    expect(tasks.graph.mergedUnder(later)).toEqual({ head: NEXT, sha: LANDED });
  });

  it("counts an earlier version as merged with the newer one that merged", () => {
    const { tasks, first, on, approve, mergeAndContinue } = parts();
    approve(first, EARLIER);
    const later = on("later", first, EARLIER);
    approve(first, APPROVED);
    expect(tasks.graph.unmergedBuiltOn(later)).toMatchObject({ head: EARLIER });
    mergeAndContinue(APPROVED);
    expect(tasks.graph.mergedUnder(later)).toEqual({ head: APPROVED, sha: LANDED });
  });

  it("keeps a part two levels up released from its wait when the open task's next approval ends", () => {
    const { tasks, first, on, approve, mergeAndContinue } = parts();
    approve(first, APPROVED);
    const second = on("second", first, APPROVED);
    approve(second, EARLIER);
    const third = on("third", second, EARLIER, [first.id, second.id]);
    expect(tasks.graph.blockersHoldingClose(third.id)).toEqual([]);
    mergeAndContinue(APPROVED);
    approve(first, NEXT, { status: "revoked" });
    expect(tasks.graph.blockersHoldingClose(third.id)).toEqual([]);
  });
});
