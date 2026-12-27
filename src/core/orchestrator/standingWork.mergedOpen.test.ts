import type { BatchChange } from "@shared/batches";
import { expect, it } from "vitest";
import { standingApproval } from "../../../tests/helpers/settleHarness";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import type { MergeAuthorization } from "../storage/taskRecords";
import { seedTask } from "../tasks/seedTask";
import { seedProject } from "../workspace/seedProject";
import { batchPlaces } from "./standingWork";
import { fixture, HOUR, T0 } from "./standingWork.fixture";

const PROJECT = "meter";
const APPROVED = Date.UTC(2026, 11, 26, 18, 0);
const BUILT_AT = APPROVED + HOUR;
const FORMED = BUILT_AT + HOUR;
const V833 = "5f52293b5b".padEnd(40, "0");
const V850 = "8a78809fc4".padEnd(40, "0");

// INF-1105's goal: a change built on another task's version can merge once that version has,
// "even while that task stays open after its merge", so it waits behind no task then. INF-850 was
// built on INF-833's version, which a batch merged while INF-833 stayed open.
it("lists a change a batch formed without as waiting behind no task once the version it was built on merged and left its task open", () => {
  const f = fixture();
  seedProject(f.db, { id: PROJECT, name: PROJECT, path: "/code/meter", delivery: "queue-pr" });
  const approve = (branch: string, head: string, at: number, more: Partial<MergeAuthorization>) =>
    standingApproval({
      at,
      approvedHead: head,
      target: { ...standingApproval().target, repoId: PROJECT, branch, prNumber: undefined },
      ...more,
    });
  const idle = (id: string, kept: MergeAuthorization) => {
    f.at(kept.at - T0);
    const { branch } = kept.target;
    const task = seedTask(f.tasks, { id, title: id, status: "completed", branch, repoId: PROJECT });
    seedDelivery(f.tasks, id, { headSha: kept.approvedHead, mergeAuthorization: kept });
    f.tasks.turns.markIdle(id);
    return task;
  };
  const base = idle("inf-833", approve("inf/inf-833", V833, APPROVED, {}));
  const built: BatchChange = {
    taskId: "inf-850",
    branch: "inf/inf-850",
    head: V850,
    title: "fix(checks): measure the changed files from the newer base",
    body: "",
    at: BUILT_AT,
    after: base.id,
  };
  idle(
    built.taskId,
    approve(built.branch, V850, BUILT_AT, {
      waiting: { on: "queue", head: V850, at: BUILT_AT },
    }),
  );
  f.tasks.placement.setBuiltOn(built.taskId, { task: base.key, branch: base.branch, head: V833 });
  f.projects.push({
    id: PROJECT,
    name: PROJECT,
    batch: { line: [built], receipts: [], leftOut: [], formed: FORMED },
  });
  f.at(FORMED - T0 + HOUR);
  const place = () => batchPlaces(f.tasks, f.host.repos).get(built.taskId);
  expect(place()).toMatchObject({ passedOver: true, behind: base.id });

  seedDelivery(f.tasks, base.id, {
    mergeAuthorization: approve("inf/inf-833", V833, APPROVED, {
      status: "consumed",
      receipt: { head: V833, sha: "f643c4c2ae".padEnd(40, "0"), at: FORMED },
    }),
  });
  expect(place()).toMatchObject({ passedOver: true });
  expect(place()).not.toHaveProperty("behind");
});
