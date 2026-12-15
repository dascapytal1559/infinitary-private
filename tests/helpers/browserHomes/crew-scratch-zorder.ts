import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import { seedProject } from "../../../src/core/workspace/seedProject";
import type { HomeRead } from "../browserFreshHome";

/** The window sends no read with arguments for this home. */
export const asked: HomeRead[] = [];

/**
 * Grouped-by-project home with Scratch workers orbiting the center and two
 * project clusters beside them, in short-title label mode.
 */
export default function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    new SettingsStore(db).setAppearance({
      theme: "dark",
      crewGrouping: "project",
      crewLabels: "short",
    });
    seedProject(db, {
      id: "repo-website",
      name: "Website",
      path: join(userDataDir, "website"),
      addedAt: 1,
    });
    seedProject(db, {
      id: "repo-shop",
      name: "Shop",
      path: join(userDataDir, "shop"),
      addedAt: 2,
    });
    const tasks = new TaskService({ db, strict: true });
    for (const [id, repoId, shortTitle] of [
      ["scratch-1", null, "Scratch release notes"],
      ["scratch-2", null, "Compare pricing copy"],
      ["web-1", "repo-website", "Homepage hero layout"],
      ["web-2", "repo-website", "Footer contrast check"],
      ["shop-1", "repo-shop", "Checkout tax rounding"],
      ["shop-2", "repo-shop", "Cart drawer animation"],
    ] as const) {
      const worktreeDir = join(userDataDir, "crew", id);
      mkdirSync(worktreeDir, { recursive: true });
      seedTask(tasks, {
        id,
        title: shortTitle,
        shortTitle,
        repoId,
        status: "completed",
        worktreeDir,
        model: { provider: "fm-mock", id: "mock-1" },
        outcome: "Waiting for the captain.",
      });
    }
  } finally {
    db.close();
  }
}
