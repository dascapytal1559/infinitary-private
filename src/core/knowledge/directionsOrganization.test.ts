/**
 * A standing direction kept for one project group (INF-381's approved plan,
 * "Keep a rule for one organization", which INF-483's approved plan widened
 * to any group; docs/knowledge.md, "Collections and who reads them"). The
 * plans' words, with this test's stand-ins: a member project's task hears
 * such a rule, another project's task does not, and the first mate hears
 * both; "A rule that gives permission works only inside"; a renamed group
 * keeps its rules; and "moving a rule still needs the captain's own yes
 * cited".
 *
 * Layer: the home's own wiring of Knowledge, groups and organizations
 * (`groupsHome`), with GitHub's answers stood in. acme-labs is the
 * organization whose group was carried over, billing and storefront are its
 * projects, and garden is a project on the person's own account.
 */
import { describe, expect, it } from "vitest";
import { groupsHome } from "../../../tests/helpers/groupsHome";
import { CaptainOverrides } from "../orchestrator/captainOverrides";
import { keptYeses } from "../tasks/alreadyAllowed";
import { KnowledgeRefusal } from "./access";
import { renderDirections } from "./directions";

const ACME_ID = "github.com/acme-labs";
const ACME = `org:${ACME_ID}`;

/** A permission rule in the shape the captain keeps one. */
const READ_ONLY_CHECKS =
  "Crewmates may run read-only checks against live Acme Labs data without asking first. Anything that writes, restarts or deploys still needs the captain's yes.";

/** Where the captain's words for a change to the group were heard. */
const HEARD = { from: "card" as const, card: "card-group" };

async function home() {
  const made = await groupsHome();
  const { knowledge, tasks } = made;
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
  return { ...made, firstMate, yesesOf, overrides };
}

describe("a rule kept for one project group", () => {
  it("reaches its projects' crews and the first mate, under the group's name, and no other project's crew", async () => {
    const { knowledge, groups, crewOf, firstMate } = await home();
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
    groups.change({ op: "change", id: ACME_ID, name: "Acme Labs" }, { heard: HEARD });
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

  it("is a yes only inside the group when heard, and no yes anywhere when not", async () => {
    const { knowledge, groups, addProject, yesesOf, overrides } = await home();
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

    // A project the organization gains reads the rule, and holds no yes from it.
    addProject("ledger", "git@github.com:acme-labs/ledger.git");
    groups.reconcile();
    expect(yesesOf("ledger")).not.toContain("d:acme-read-only");
    expect(overrides.citedDirection("t-ledger", "d:acme-read-only")).toMatchObject({
      ok: false,
      text: expect.stringContaining("only once the captain confirms it"),
    });
  });

  it("keeps its rules when the group is renamed, and goes on reaching a project whose address leaves the owner", async () => {
    const { knowledge, groups, repos, crewOf } = await home();
    knowledge.directions.change({
      op: "add",
      id: "acme-no-devlog",
      scope: ACME,
      text: "Keep no devlog files in Acme Labs repositories.",
      reason: "The captain asked.",
    });

    groups.change({ op: "change", id: ACME_ID, name: "Acme Labs" }, { heard: HEARD });
    groups.change({ op: "change", id: ACME_ID, name: "Acme" }, { heard: HEARD });
    expect(crewOf("billing")).toEqual(["acme-no-devlog"]);
    const read = knowledge.directions.read({ id: "acme-no-devlog" });
    expect(read.state === "ready" && read.direction).toMatchObject({
      scope: ACME,
      scopeName: "Acme",
    });

    repos.configure("repo-storefront", { origin: "git@github.com:robin/storefront.git" });
    // "a project it loses keeps them until the person answers"
    expect(crewOf("storefront")).toEqual(["acme-no-devlog"]);
    expect(crewOf("billing")).toEqual(["acme-no-devlog"]);
  });

  it("moves into a group only with the captain's words cited, and saves nothing without them", async () => {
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

  it("is offered for each group, and refused for an organization that is none", async () => {
    const { knowledge } = await home();

    expect(knowledge.window.collections()).toMatchObject({
      state: "ready",
      collections: [
        { scope: "captain", private: true },
        { scope: ACME, name: "Acme-Labs", private: false, directions: 0 },
        { scope: "repo-billing", name: "billing" },
        { scope: "repo-garden", name: "garden" },
        { scope: "repo-radio", name: "radio" },
        { scope: "repo-storefront", name: "storefront" },
        { scope: "repo-tides", name: "tides" },
      ],
    });
    expect(() =>
      knowledge.directions.change({
        op: "add",
        scope: "org:github.com/robin",
        text: "Keep robin's projects tidy.",
        reason: "The captain asked.",
      }),
    ).toThrow("No project group has that scope.");
  });
});
