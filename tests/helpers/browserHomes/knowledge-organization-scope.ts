import { join } from "node:path";
import { openDatabase } from "../../../src/core/storage/db";
import { KnowledgeStore } from "../../../src/core/storage/knowledgeStore";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import { seedProject } from "../../../src/core/workspace/seedProject";
import type { HomeRead } from "../browserFreshHome";

/** What the organization-scope story keeps, and the organization its filter narrows to. */
export type Input = {
  /** The organization, by its GitHub owner, and the name its group goes by. */
  organization: { owner: string; name: string };
  /** Projects by name, each under a GitHub owner, or none for one kept on this computer. */
  projects: { name: string; owner?: string }[];
  /** Rules by id, each kept for the organization or for Everywhere. */
  rules: { id: string; title: string; text: string; forOrganization: boolean }[];
};

/** The Directions list's reads: every rule, then the organization's once the Project filter picks it. */
export const asked: HomeRead[] = [
  ["inf:knowledge:directions", [{ scope: "all", page: 0 }]],
  ["inf:knowledge:directions", [{ scope: "org:github.com/acme-labs", page: 0 }]],
];

/**
 * Projects under one GitHub organization the home already knows, one on the
 * person's own account and one with no address, with rules kept for the
 * organization and for Everywhere, written through the core's own stores.
 */
export default function seed(userDataDir: string, input: Input): void {
  const { owner, name } = input.organization;
  const db = openDatabase(userDataDir);
  try {
    new SettingsStore(db).setProjectOwners({
      [`github.com/${owner}`]: { kind: "organization", login: owner, name },
    });
    for (const [index, project] of input.projects.entries())
      seedProject(db, {
        id: `repo-${project.name}`,
        name: project.name,
        path: join(userDataDir, project.name),
        addedAt: index + 1,
        ...(project.owner ? { origin: `git@github.com:${project.owner}/${project.name}.git` } : {}),
      });
  } finally {
    db.close();
  }
  const store = KnowledgeStore.open(join(userDataDir, "knowledge"));
  try {
    const at = Date.UTC(2026, 11, 15, 9, 0);
    for (const [index, rule] of input.rules.entries())
      store.saveDirection(
        {
          id: rule.id,
          scope: rule.forOrganization ? `org:github.com/${owner}` : "everywhere",
          title: rule.title,
          text: rule.text,
          origin: "captain-turn",
          revision: 1,
          retired: false,
          createdAt: at + index,
          updatedAt: at + index,
        },
        "publish",
        "Written in Settings",
        { from: "window" },
      );
  } finally {
    store.close();
  }
}
