import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import { seedProject } from "../../../src/core/workspace/seedProject";

/** What the crew-organizations and crew-organization-icons tests' stories read back. */
export type Input = {
  theme?: "dark" | "light";
  /** `owner` is the GitHub owner its address names, whose group it rings in; none for a project kept on this computer. */
  projects: { name: string; key: string; crew: number; owner?: string }[];
};

/** A home grouped by project, each project with its own working crew. */
export default function seed(userDataDir: string, input: Input): void {
  const db = openDatabase(userDataDir);
  try {
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: input.theme ?? "dark", crewGrouping: "project" });
    const tasks = new TaskService({ db, strict: true });
    input.projects.forEach(({ name, key, crew, owner }, index) => {
      const repoId = `repo-${name}`;
      seedProject(db, {
        id: repoId,
        name,
        key,
        path: join(userDataDir, name),
        addedAt: index + 1,
        ...(owner ? { origin: `git@github.com:${owner}/${name}.git` } : {}),
      });
      for (let n = 1; n <= crew; n++) {
        const worktreeDir = join(userDataDir, "crew", `${name}-${n}`);
        mkdirSync(worktreeDir, { recursive: true });
        seedTask(tasks, {
          id: `${name}-${n}`,
          title: `Work ${n} in ${name}`,
          repoId,
          status: "completed",
          worktreeDir,
          model: { provider: "fm-mock", id: "mock-1" },
          outcome: "Waiting for the captain.",
        });
      }
    });
  } finally {
    db.close();
  }
}
