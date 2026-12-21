import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { groupIconKey } from "@shared/projectIcon";
import { openDatabase } from "../../../src/core/storage/db";
import { ProjectStore } from "../../../src/core/storage/projectStore";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import { seedProject } from "../../../src/core/workspace/seedProject";
import type { HomeRead } from "../browserFreshHome";

/** The app's own 256 px icon, standing in for a group icon someone chose. */
const ICON = readFileSync(
  fileURLToPath(new URL("../../../packaging/build/linux-icons/256x256.png", import.meta.url)),
);
const ICON_HASH = createHash("sha256").update(ICON).digest("hex");

/** An organization with an icon reads its picture by its hash. */
export const asked: HomeRead[] = [["inf:projects:icon", [ICON_HASH]]];

/** What the crew-organizations and crew-organization-icons tests' stories read back. */
export type Input = {
  theme?: "dark" | "light";
  /** `owner` is the GitHub owner its address names; none for a project kept on this computer. */
  projects: { name: string; key: string; crew: number; owner?: string }[];
  /** The owners the home already knows as organizations, the name given to each, if any, and whether it has an icon. */
  organizations?: { owner: string; name?: string; icon?: boolean }[];
};

/** A home grouped by project, each project with its own working crew. */
export default function seed(userDataDir: string, input: Input): void {
  const db = openDatabase(userDataDir);
  try {
    const settings = new SettingsStore(db);
    settings.setAppearance({ theme: input.theme ?? "dark", crewGrouping: "project" });
    settings.setProjectOwners(
      Object.fromEntries(
        (input.organizations ?? []).map(({ owner, name }) => [
          `github.com/${owner}`,
          { kind: "organization", login: owner, ...(name ? { name } : {}) },
        ]),
      ),
    );
    const { icons } = new ProjectStore(db);
    for (const { owner, icon } of input.organizations ?? [])
      if (icon) icons.set(groupIconKey(`github.com/${owner}`), { hash: ICON_HASH, png: ICON });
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
