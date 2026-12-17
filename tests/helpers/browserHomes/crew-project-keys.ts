import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../../../src/core/storage/db";
import { ProjectStore } from "../../../src/core/storage/projectStore";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import { seedProject } from "../../../src/core/workspace/seedProject";
import type { HomeRead } from "../browserFreshHome";

/** The app's own 256 px icon, standing in for a project icon someone chose. */
const ICON = readFileSync(
  fileURLToPath(new URL("../../../packaging/build/linux-icons/256x256.png", import.meta.url)),
);
const ICON_HASH = createHash("sha256").update(ICON).digest("hex");

/** The sun of the project with an icon reads its picture by its hash. */
export const asked: HomeRead[] = [["inf:projects:icon", [ICON_HASH]]];

/** What the crew-project-keys test's story reads back. */
type Input = { projects: { name: string; key: string; icon?: boolean }[] };

/** A home grouped by project on Project labels' Icons, each project with one working crewmate. */
export default function seed(userDataDir: string, input: Input): void {
  const db = openDatabase(userDataDir);
  try {
    new SettingsStore(db).setAppearance({ theme: "dark", crewGrouping: "project" });
    const tasks = new TaskService({ db, strict: true });
    const projects = new ProjectStore(db);
    input.projects.forEach(({ name, key, icon }, index) => {
      const repoId = `repo-${name}`;
      seedProject(db, { id: repoId, name, key, path: join(userDataDir, name), addedAt: index + 1 });
      if (icon) {
        const project = projects.forRepo(repoId);
        if (!project) throw new Error(`${name} has no project`);
        projects.icons.set(project.id, { hash: ICON_HASH, png: ICON });
      }
      const worktreeDir = join(userDataDir, "crew", name);
      mkdirSync(worktreeDir, { recursive: true });
      seedTask(tasks, {
        id: `${name}-1`,
        title: `Work in ${name}`,
        repoId,
        status: "completed",
        worktreeDir,
        model: { provider: "fm-mock", id: "mock-1" },
        outcome: "Waiting for the captain.",
      });
    });
  } finally {
    db.close();
  }
}
