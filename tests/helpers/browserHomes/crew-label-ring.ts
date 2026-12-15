import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

/** The window sends no read with arguments for this home. */
export const asked: HomeRead[] = [];

/** One finished crewmate kept on the stage, with a short title and model. */
export default function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    // A real finished task has a workspace, or boot starts it again.
    const worktreeDir = join(userDataDir, "crew");
    mkdirSync(worktreeDir, { recursive: true });
    seedTask(new TaskService({ db, strict: true }), {
      id: "ring-crew",
      title: "Label the tide chart axis",
      shortTitle: "Tide chart labels",
      status: "completed",
      worktreeDir,
      model: { provider: "fm-mock", id: "mock-1" },
      shape: { kind: "unclear" },
    });
  } finally {
    db.close();
  }
}
