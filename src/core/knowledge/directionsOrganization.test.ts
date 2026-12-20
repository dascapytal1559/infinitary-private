/**
 * A standing direction kept for one organization (INF-381's approved plan,
 * "Keep a rule for one organization"; docs/knowledge.md, "Collections and
 * who reads them"). The captain's words: "Done when: the editor lists Based
 * Capital; a wolframe task hears such a rule, an aussie-radar task does not,
 * and the first mate hears both", "A rule that gives permission works only
 * inside the organization", "Store the GitHub owner, so a renamed group
 * keeps its rules; a project that leaves stops hearing them", and "moving a
 * rule still needs the captain's own yes cited".
 *
 * Layer: the home's own wiring (`startHomeKnowledge`) over the home's
 * organization lookup (`ProjectOrganizations`), with GitHub's answers about
 * each owner stood in, on an in-memory record. Here acme-labs stands for an
 * organization such as Based Capital, billing and storefront for its
 * projects, and garden for a project on the person's own account.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CaptainOverrides } from "../orchestrator/captainOverrides";
import { appPathsFor } from "../paths";
import { openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { keptYeses } from "../tasks/alreadyAllowed";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { ProjectOrganizations } from "../workspace/projectOrganizations";
import { RepoRegistry } from "../workspace/repoRegistry";
import { seedProject } from "../workspace/seedProject";
import { KnowledgeRefusal } from "./access";
import { renderDirections } from "./directions";
import { startHomeKnowledge } from "./homeKnowledge";

/** What GitHub answers about each owner, trimmed to the fields that say who it is. */
const GITHUB: Record<string, string> = {
  "/users/acme-labs": '{"login":"Acme-Labs","id":9919,"type":"Organization"}',
  "/users/robin": '{"login":"robin","id":583231,"type":"User"}',
};

/** The person the app's GitHub sign-in is. */
const SIGNED_IN = "sam";

const ACME = "org:github.com/acme-labs";

/** A permission rule in the shape the captain keeps one. */
const READ_ONLY_CHECKS =
  "Crewmates may run read-only checks against live Acme Labs data without asking first. Anything that writes, restarts or deploys still needs the captain's yes.";

async function home() {
  const db = openInMemoryDatabase();
  const root = scratchDir("infinitary-organization-rules-");
  const origins = {
    billing: "git@github.com:Acme-Labs/billing.git",
    storefront: "https://github.com/acme-labs/storefront.git",
    garden: `git@github.com:${SIGNED_IN}/garden.git`,
  };
  for (const [name, origin] of Object.entries(origins))
    seedProject(db, { id: `repo-${name}`, name, path: join(root, name), origin });
  const repos = new RepoRegistry(db, root);
  const tasks = new TaskService({ db, strict: true });
  const organizations = new ProjectOrganizations({
    projects: tasks.projects,
    repos,
    store: new SettingsStore(db),
    signedInAs: () => SIGNED_IN,
    reads: () => async (path) => ({
      status: 200,
      body: GITHUB[path.toLowerCase()] ?? '{"message":"Not Found"}',
    }),
    changed: () => {},
  });
  await organizations.read();
  const knowledge = startHomeKnowledge({
    db,
    paths: appPathsFor(scratchDir("infinitary-home-")),
    repos,
    tasks,
    closingResolutionOf: () => undefined,
    organizationOf: (projectId) => organizations.of(projectId),
    broadcastEvent: () => {},
    now: () => 1_792_000_000_000,
  });
  for (const name of Object.keys(origins))
    seedTask(tasks, {
      id: `t-${name}`,
      title: `Work in ${name}`,
      status: "running",
      repoId: `repo-${name}`,
    });
  const crewOf = (name: string) =>
    knowledge.directions
      .standing({ kind: "crewmate", taskId: `t-${name}`, repoId: `repo-${name}` })
      .map((row) => row.id);
  const firstMate = () =>
    knowledge.directions
      .standing({ kind: "firstmate", origin: "captain-turn", canCreate: true })
      .map((row) => row.id);
  const yesesOf = (name: string) => {
    const record = tasks.get(`t-${name}`);
    if (!record) throw new Error(`No task in ${name}.`);
    return keptYeses(tasks, record, undefined, knowledge.directions).map((yes) => yes.card);
  };
  const overrides = new CaptainOverrides(
    { tasks, knowledge } as unknown as ConstructorParameters<typeof CaptainOverrides>[0],
    {} as ConstructorParameters<typeof CaptainOverrides>[1],
  );
  return { knowledge, organizations, repos, crewOf, firstMate, yesesOf, overrides };
}

describe("a rule kept for one organization", () => {
  it("reaches its projects' crews and the first mate, under the group's name, and no other project's crew", async () => {
    const { knowledge, organizations, crewOf, firstMate } = await home();
    knowledge.directions.change({
      op: "add",
      id: "acme-no-devlog",
      scope: ACME,
      title: "No devlog files in Acme Labs repos",
      text: "Keep no devlog files in Acme Labs repositories.",
      reason: "The captain asked.",
    });

    expect(crewOf("billing")).toEqual(["acme-no-devlog"]);
    expect(crewOf("storefront")).toEqual(["acme-no-devlog"]);
    expect(crewOf("garden")).toEqual([]);
    expect(firstMate()).toEqual(["acme-no-devlog"]);

    // The group goes by its owner's name until it is given one.
    organizations.name("github.com/acme-labs", "Acme Labs");
    const served = knowledge.directions.standing({
      kind: "crewmate",
      taskId: "t-billing",
      repoId: "repo-billing",
    });
    expect(JSON.parse(renderDirections(served)?.split("\n").at(-1) ?? "{}")).toMatchObject({
      id: "d:acme-no-devlog",
      scope: ACME,
      project: "Acme Labs",
    });
  });

  it("is a yes only inside the organization when heard, and no yes anywhere when not", async () => {
    const { knowledge, yesesOf, overrides } = await home();
    knowledge.directions.change({
      op: "add",
      id: "acme-read-only",
      scope: ACME,
      text: READ_ONLY_CHECKS,
      reason: "The captain said it on a card.",
      heard: { from: "card", card: "card-read-only-checks", title: "Read-only live checks" },
    });
    knowledge.directions.change({
      op: "add",
      id: "acme-unheard",
      scope: ACME,
      text: "Prefer small pull requests in Acme Labs repositories.",
      reason: "The first mate's own judgment.",
    });

    expect(yesesOf("billing")).toContain("d:acme-read-only");
    expect(yesesOf("storefront")).toContain("d:acme-read-only");
    expect(yesesOf("garden")).not.toContain("d:acme-read-only");
    expect(overrides.citedDirection("t-billing", "d:acme-read-only").ok).toBe(true);
    expect(overrides.citedDirection("t-garden", "d:acme-read-only").ok).toBe(false);
    for (const name of ["billing", "storefront", "garden"])
      expect(yesesOf(name)).not.toContain("d:acme-unheard");
  });

  it("keeps its rules when the group is renamed, and stops reaching a project whose address leaves the owner", async () => {
    const { knowledge, organizations, repos, crewOf } = await home();
    knowledge.directions.change({
      op: "add",
      id: "acme-no-devlog",
      scope: ACME,
      text: "Keep no devlog files in Acme Labs repositories.",
      reason: "The captain asked.",
    });

    organizations.name("github.com/acme-labs", "Acme Labs");
    organizations.name("github.com/acme-labs", "Acme");
    expect(crewOf("billing")).toEqual(["acme-no-devlog"]);
    const read = knowledge.directions.read({ id: "acme-no-devlog" });
    expect(read.state === "ready" && read.direction).toMatchObject({
      scope: ACME,
      scopeName: "Acme",
    });

    repos.configure("repo-storefront", { origin: "git@github.com:robin/storefront.git" });
    expect(crewOf("storefront")).toEqual([]);
    expect(crewOf("billing")).toEqual(["acme-no-devlog"]);
  });

  it("moves into an organization only with the captain's words cited, and saves nothing without them", async () => {
    const { knowledge, crewOf } = await home();
    knowledge.directions.change({
      op: "add",
      id: "billing-read-only",
      scope: "repo-billing",
      text: READ_ONLY_CHECKS,
      reason: "The captain said it on a card.",
      heard: { from: "card", card: "card-read-only-checks", title: "Read-only live checks" },
    });

    expect(() =>
      knowledge.directions.change({
        op: "revise",
        id: "billing-read-only",
        scope: ACME,
        text: READ_ONLY_CHECKS,
        reason: "Every Acme Labs project should hear it.",
      }),
    ).toThrow(KnowledgeRefusal);
    expect(crewOf("storefront")).toEqual([]);
    const unmoved = knowledge.directions.read({ id: "billing-read-only" });
    expect(unmoved.state === "ready" && unmoved.direction.revision).toBe(1);

    const moved = knowledge.directions.change({
      op: "revise",
      id: "billing-read-only",
      scope: ACME,
      text: READ_ONLY_CHECKS,
      reason: "The captain picked it on the plan card.",
      heard: { from: "card", card: "card-plan-rules", title: "Which rules move" },
    });
    expect(moved.direction).toMatchObject({ scope: ACME, revision: 2 });
    expect(moved.direction.heard).toMatchObject({ from: "card", card: "card-plan-rules" });
    expect(crewOf("storefront")).toEqual(["billing-read-only"]);

    // Rewording it where it already is needs no citation.
    knowledge.directions.change({
      op: "revise",
      id: "billing-read-only",
      scope: ACME,
      text: `${READ_ONLY_CHECKS} Keep each check within a few hours.`,
      reason: "The first mate's own wording.",
    });
    const reworded = knowledge.directions.read({ id: "billing-read-only" });
    expect(reworded.state === "ready" && reworded.direction.revision).toBe(3);
  });

  it("is offered for each organization a project belongs to, and refused for one no project does", async () => {
    const { knowledge } = await home();

    expect(knowledge.window.collections()).toMatchObject({
      state: "ready",
      collections: [
        { scope: "captain", private: true },
        { scope: ACME, name: "Acme-Labs", private: false, directions: 0 },
        { scope: "repo-billing", name: "billing" },
        { scope: "repo-garden", name: "garden" },
        { scope: "repo-storefront", name: "storefront" },
      ],
    });
    expect(() =>
      knowledge.directions.change({
        op: "add",
        scope: "org:github.com/robin",
        text: "Keep robin's projects tidy.",
        reason: "The captain asked.",
      }),
    ).toThrow("No project on your list belongs to that organization.");
  });
});
