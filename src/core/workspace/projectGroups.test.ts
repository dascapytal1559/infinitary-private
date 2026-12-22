/**
 * Organization groups: Kun's change to row 10 of the design pass (INF-589),
 * "Draw projects together by the GitHub owner in their address. No hand-made
 * or nested groups, no Groups page, no GitHub owner lookup." What it keeps of
 * INF-483's approved plan, each case naming the plan's rule it holds: a rule
 * kept for an organization reaches its projects, a project it gains holds no
 * yes until the person says so, and a move names the rules it hands out.
 *
 * Layer: the groups' owner over the home's own projects, organizations and
 * Knowledge (`groupsHome`), with the card stack stood in.
 */
import { describe, expect, it } from "vitest";
import { groupsHome } from "../../../tests/helpers/groupsHome";

const ACME = "org:github.com/acme-labs";

describe("a move between projects", () => {
  // Moving a repository changes who holds a yes too: the plan's "no project
  // gains or loses one without your click or your own words".
  it("names the rules a repository starts or stops reading when it moves", async () => {
    const home = await groupsHome();
    home.addProject("orbit", "git@github.com:orbit-works/orbit.git");
    home.groups.reconcile();
    home.keepRule("deploy", ACME, "Deploy on green");
    home.keepRule("orbit-deploys", "org:github.com/orbit-works", "Deploy orbit projects");

    const storefront = home.tasks.projects.get(home.projectId("storefront"));
    if (!storefront) throw new Error("storefront is gone.");
    const move = home.repos.planMove(["repo-orbit"], storefront.key);
    const shown = home.groups.previewMove(move);
    expect(shown.shifts).toEqual([
      {
        project: { id: "repo-orbit", name: "orbit" },
        shift: "starts",
        rules: [{ id: "deploy", title: "Deploy on green" }],
      },
      {
        project: { id: "repo-orbit", name: "orbit" },
        shift: "stops",
        rules: [{ id: "orbit-deploys", title: "Deploy orbit projects" }],
      },
    ]);

    // New words under the same title are not the ones the person was shown.
    home.rewordRule("deploy", "Deploy on green, production too.");
    const reworded = home.groups.previewMove(move);
    expect(reworded.shifts).toEqual(shown.shifts);
    expect(reworded.digest).not.toBe(shown.digest);
  });

  it("refuses a move into an organization while Knowledge cannot be read, and lets any other go", async () => {
    const home = await groupsHome();
    const keyOf = (name: string) => {
      const project = home.tasks.projects.get(home.projectId(name));
      if (!project) throw new Error(`${name} is gone.`);
      return project.key;
    };
    home.loseKnowledge();

    const into = home.repos.planMove(["repo-garden"], keyOf("storefront"));
    expect(() => home.groups.previewMove(into)).toThrow("Knowledge could not be read");
    const beside = home.repos.planMove(["repo-radio"], keyOf("tides"));
    expect(home.groups.previewMove(beside).shifts).toEqual([]);
  });
});

describe("a project its organization brings or takes", () => {
  const gained = async () => {
    const home = await groupsHome();
    home.keepRule("deploy", ACME, "Deploy on green");
    home.addProject("ledger", "git@github.com:acme-labs/ledger.git");
    home.groups.reconcile();
    return home;
  };

  // "a project the organization gains reads the rules at once without their
  // heard mark until the person clicks one card"
  it("reads the rules at once, and holds no yes until the person says so", async () => {
    const home = await gained();
    expect(home.crewOf("ledger")).toEqual(["deploy"]);
    expect(home.heardBy("ledger")).toEqual([]);
    expect(home.heardBy("billing")).toEqual(["deploy"]);
    expect(home.card()?.title).toBe("Let permissions from acme-labs count in ledger?");
    expect(home.card()?.body).toContain("<li>Deploy on green</li>");

    home.press("apply");
    expect(home.heardBy("ledger")).toEqual(["deploy"]);
    expect(home.cards.size).toBe(0);
  });

  it("goes on reading them with no yes after Not now, and is not asked about again", async () => {
    const home = await gained();
    home.press("decline");
    home.keepRule("restart", ACME, "Restart the server");
    expect(home.crewOf("ledger").sort()).toEqual(["deploy", "restart"]);
    expect(home.heardBy("ledger")).toEqual([]);
    expect(home.cards.size).toBe(0);
  });

  it("changes nothing on a card asked before the rules moved on", async () => {
    const home = await gained();
    const effect = home.card()?.actions?.[0]?.effect;
    home.keepRule("restart", ACME, "Restart the server");
    if (effect?.kind !== "host" || !("arg" in effect) || !effect.arg) throw new Error("No offer.");
    home.groups.answer(effect.arg, true);
    expect(home.heardBy("ledger")).toEqual([]);
    expect(home.card()?.body).toContain("Restart the server");
  });

  // Kun's change: no hand-made groups, so nothing keeps a project in an
  // organization its address no longer names.
  it("stops reading the rules when it leaves the organization, with no card", async () => {
    const home = await groupsHome();
    home.keepRule("deploy", ACME, "Deploy on green");
    home.repos.configure("repo-storefront", { origin: "git@github.com:robin/storefront.git" });
    home.groups.reconcile();
    expect(home.crewOf("storefront")).toEqual([]);
    expect(home.crewOf("billing")).toEqual(["deploy"]);
    expect(home.cards.size).toBe(0);
  });
});
