import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import { seedProject } from "../../../src/core/workspace/seedProject";
import type { CrewGrouping } from "../../../src/shared/preferences";
import type { HomeRead } from "../browserFreshHome";

/** The window sends no read with arguments for this home. */
export const asked: HomeRead[] = [];

/** What the crew-computer-wings test's story reads back. */
export type Input = {
  grouping: CrewGrouping;
  /** The paired computer the remote crew run on. */
  deviceId: string;
  projects: { id: string; name: string; key: string }[];
  /** Each crewmate: its project (null is Scratch) and its computer (null is this one). */
  crew: { id: string; title: string; project: string | null; device: string | null }[];
};

/** A home with crew in several projects on this computer and on one other. */
export default function seed(userDataDir: string, input: Input): void {
  const db = openDatabase(userDataDir);
  try {
    new SettingsStore(db).setAppearance({
      theme: "dark",
      crewGrouping: input.grouping,
      crewLabels: "short",
    });
    for (const [index, { id, name, key }] of input.projects.entries())
      seedProject(db, { id, name, key, path: join(userDataDir, name), addedAt: index + 1 });
    const tasks = new TaskService({ db, strict: true });
    for (const { id, title, project, device } of input.crew) {
      const worktreeDir = join(userDataDir, "crew", id);
      mkdirSync(worktreeDir, { recursive: true });
      seedTask(tasks, {
        id,
        title,
        shortTitle: title,
        repoId: project,
        status: "completed",
        worktreeDir,
        deviceId: device ?? undefined,
        sessionFile: device ? `placed-${id}.jsonl` : undefined,
        model: { provider: "fm-mock", id: "mock-1" },
        outcome: "Waiting for the captain.",
      });
    }
  } finally {
    db.close();
  }
}
