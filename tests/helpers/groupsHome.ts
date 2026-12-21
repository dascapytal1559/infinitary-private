import { join } from "node:path";
import type { Card } from "@shared/cards";
import { startHomeKnowledge } from "../../src/core/knowledge/homeKnowledge";
import { appPathsFor } from "../../src/core/paths";
import { openInMemoryDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { ProjectGroups } from "../../src/core/workspace/projectGroups";
import { ProjectOrganizations } from "../../src/core/workspace/projectOrganizations";
import { RepoRegistry } from "../../src/core/workspace/repoRegistry";
import { seedProject } from "../../src/core/workspace/seedProject";
import { scratchDir } from "./scratchDirs";

/** What GitHub answers about each owner, trimmed to the fields that say who it is. */
const GITHUB: Record<string, string> = {
  "/users/acme-labs": '{"login":"Acme-Labs","id":9919,"type":"Organization"}',
  "/users/orbit-works": '{"login":"orbit-works","id":4412,"type":"Organization"}',
  "/users/robin": '{"login":"robin","id":583231,"type":"User"}',
};

/** The person the app's GitHub sign-in is. */
const SIGNED_IN = "sam";

/**
 * A home's projects, their organizations, its project groups and its
 * Knowledge, wired to each other as `startHomeProjects` wires them, on an
 * in-memory record. acme-labs is an organization with billing and storefront;
 * garden, radio and tides are on the person's own account. Every project has a
 * running task, `t-<name>`.
 */
export async function groupsHome({
  before,
  knowledgeReads = true,
}: {
  before?: (settings: SettingsStore) => void;
  /** Whether Knowledge can be read while the groups are carried over. */
  knowledgeReads?: boolean;
} = {}) {
  const db = openInMemoryDatabase();
  const root = scratchDir("infinitary-project-groups-");
  const settings = new SettingsStore(db);
  const repos = new RepoRegistry(db, root);
  const tasks = new TaskService({ db, strict: true });
  const cards = new Map<string, Card>();
  let clock = 1_792_000_000_000;

  const addProject = (name: string, origin: string) => {
    seedProject(db, { id: `repo-${name}`, name, path: join(root, name), origin });
    seedTask(tasks, {
      id: `t-${name}`,
      title: `Work in ${name}`,
      status: "running",
      repoId: `repo-${name}`,
    });
  };
  addProject("billing", "git@github.com:Acme-Labs/billing.git");
  addProject("storefront", "https://github.com/acme-labs/storefront.git");
  for (const name of ["garden", "radio", "tides"])
    addProject(name, `git@github.com:${SIGNED_IN}/${name}.git`);

  const organizations = new ProjectOrganizations({
    projects: tasks.projects,
    repos,
    store: settings,
    signedInAs: () => SIGNED_IN,
    reads: () => async (path) => ({
      status: 200,
      body: GITHUB[path.toLowerCase()] ?? '{"message":"Not Found"}',
    }),
    changed: () => groups.reconcile(),
  });
  const knowledge = startHomeKnowledge({
    db,
    paths: appPathsFor(scratchDir("infinitary-home-")),
    repos,
    tasks,
    closingResolutionOf: () => undefined,
    groups: () => groups,
    broadcastEvent: () => {},
    now: () => clock,
  });
  const groups: ProjectGroups = new ProjectGroups({
    projects: tasks.projects,
    repos,
    store: settings,
    organizationOf: (projectId) => organizations.of(projectId),
    organizationOfRepository: (repoId) => organizations.ofRepository(repoId),
    rules: () => (knowledgeReads ? knowledge.directions.keptForGroups() : undefined),
    changed: () => knowledge.readersChanged(),
    card: (id) => cards.get(id),
    raise: (card) => void cards.set(card.id, card as Card),
    withdraw: (id) => void cards.delete(id),
    note: () => {},
    now: () => clock++,
  });
  // The organizations were read by the version before this one, which made a group of each.
  settings.setProjectGroups([]);
  await organizations.read();
  db.prepare("DELETE FROM settings WHERE key = 'project-groups'").run();
  before?.(settings);
  groups.carry();
  knowledgeReads = true;
  knowledge.onChange(() => groups.reconcile());

  const projectId = (name: string) => {
    const project = tasks.projects.list().find((each) => each.name === name);
    if (!project) throw new Error(`No project called ${name}.`);
    return project.id;
  };
  const served = (name: string) =>
    knowledge.directions.standing({
      kind: "crewmate",
      taskId: `t-${name}`,
      repoId: `repo-${name}`,
    });
  return {
    repos,
    tasks,
    organizations,
    groups,
    knowledge,
    cards,
    projectId,
    addProject,
    /** The ids of the directions a project's crew reads. */
    crewOf: (name: string) => served(name).map((row) => row.id),
    /** Those it reads as heard from the person, which alone are a yes. */
    heardBy: (name: string) =>
      served(name)
        .filter((row) => row.heard)
        .map((row) => row.id),
    /** A rule the person gave as a yes, kept under a group's scope. */
    keepRule: (id: string, scope: string, title = `Rule ${id}`) =>
      knowledge.directions.change({
        op: "add",
        id,
        scope,
        title,
        text: `${title}, without asking first.`,
        reason: "The captain said it on a card.",
        heard: { from: "card", card: `card-${id}`, title },
      }),
    /** New words for a rule under the title it had, as a revision the person made. */
    rewordRule: (id: string, text: string) =>
      knowledge.directions.change({
        op: "revise",
        id,
        text,
        reason: "The captain said it on a card.",
        heard: { from: "card", card: `card-${id}` },
      }),
    loseKnowledge: () => {
      knowledgeReads = false;
    },
    /** The one card up about a project that joined or left. */
    card: () => {
      const [card, ...more] = cards.values();
      if (more.length) throw new Error(`${cards.size} cards are up.`);
      return card;
    },
    /** Presses the card's button, as the host does with its effect. */
    press: (choice: "apply" | "decline") => {
      const [card] = cards.values();
      const effect = card?.actions?.find((action) => action.id.startsWith(choice))?.effect;
      if (effect?.kind !== "host" || !("arg" in effect) || !effect.arg)
        throw new Error("No such button.");
      groups.answer(effect.arg, choice === "apply");
    },
  };
}
