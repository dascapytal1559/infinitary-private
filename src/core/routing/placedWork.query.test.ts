import { expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { DecisionStore } from "../storage/decisionStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { ACTIVE_WORK_SQL, PlacedWorkScores } from "./placedWork";

it("reads each task's newest route once, however often the task was routed", () => {
  const db = freshDatabase();
  const tasks = new TaskService({ db });
  const decisions = new DecisionStore(db);
  const route = (taskId: string, model: string | null) =>
    decisions.recordRouting({
      taskId,
      provider: "anthropic-claude",
      model,
      bucket: "medium",
      served: "medium",
      rule: "R4",
      reasons: [],
    });
  for (const id of ["often", "once", "unrouted", "unplaced"])
    seedTask(tasks, { id, title: id, status: "running" });
  for (let at = 0; at < 40; at++) route("often", `model-${at}`);
  route("once", "model-once");
  // Its newest route placed it on no model, so its earlier one says nothing.
  route("unplaced", "model-before");
  route("unplaced", null);

  const { work } = new PlacedWorkScores(db).data([]);
  expect(work.map(({ id, model }) => [id, model]).sort()).toEqual([
    ["often", "model-39"],
    ["once", "model-once"],
  ]);

  // Reading a task's routes again at each of them costs their square (#2467), so
  // count the decisions the read visits. SQLite finds a temporary view before
  // the table it is named after.
  let visited = 0;
  db.function("visit", () => {
    visited += 1;
    return 1;
  });
  db.exec("CREATE TEMP VIEW decisions AS SELECT * FROM main.decisions WHERE visit()");
  const routes = 40 + 1 + 2;
  expect(db.prepare(ACTIVE_WORK_SQL).all(0)).not.toEqual([]);
  expect(visited).toBeGreaterThan(0);
  // At most once to find the newest and once more to read it.
  expect(visited).toBeLessThanOrEqual(2 * routes);
});
