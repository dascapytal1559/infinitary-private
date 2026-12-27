import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

/** One idle task, whose record's thread names the model that reads it. */
export const asked: HomeRead[] = [["inf:tasks:detail", ["chart-harbour"]]];

export default function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    seedTask(new TaskService({ db, strict: true }), {
      id: "chart-harbour",
      title: "Chart the harbour",
      goal: "Chart it before the spring tide.",
      status: "idle",
    });
  } finally {
    db.close();
  }
}
