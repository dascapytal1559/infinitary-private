/**
 * Project groups (INF-483's approved plan). The captain: "I would want it to
 * be composable. Like we can manually create a collection of projects." Their
 * answers on the plan's card: "Several groups, and groups inside groups", and
 * "Every group shows on Home". Each case below names the plan's rule it holds.
 *
 * Layer: the groups' owner over the home's own projects, organizations and
 * Knowledge (`groupsHome`), with GitHub's answers and the card stack stood in.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "@shared/actions";
import { groupIconKey } from "@shared/projectIcon";
import { describe, expect, it } from "vitest";
import { groupsHome } from "../../../tests/helpers/groupsHome";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { projectHandlers } from "../dispatcher/projectHandlers";
import type { SettingsStore } from "../storage/settingsStore";
import { projectViews } from "../tasks/taskView";
import { ProjectIcons } from "./projectIcons";

const ACME_ID = "github.com/acme-labs";
const ACME = `org:${ACME_ID}`;

const made = (home: Awaited<ReturnType<typeof groupsHome>>, name: string) => {
  const group = home.groups.view().groups.find((each) => each.name === name);
  if (!group?.scope) throw new Error(`No group called ${name}.`);
  return { ...group, scope: group.scope };
};
const memberNames = (home: Awaited<ReturnType<typeof groupsHome>>, name: string) => {
  const { projects } = home.groups.view();
  return made(home, name)
    .members.map((member) => projects.find((project) => project.id === member.id)?.name)
    .sort();
};

describe("the groups carried over from organizations", () => {
  // "Based Capital becomes your first group ... with the same name, ring and five projects."
  it("keep their id, their given name and their projects, each still counting", async () => {
    const home = await groupsHome({
      before: (settings) => {
        const owners = settings.getProjectOwners();
        const acme = owners[ACME_ID];
        if (!acme) throw new Error("GitHub was not read.");
        settings.setProjectOwners({ ...owners, [ACME_ID]: { ...acme, name: "Acme Research" } });
      },
    });
    home.keepRule("deploy", ACME);

    expect(home.groups.view().groups).toMatchObject([
      { id: ACME_ID, name: "Acme Research", organizations: [ACME_ID], scope: ACME },
    ]);
    expect(memberNames(home, "Acme Research")).toEqual(["billing", "storefront"]);
    expect(home.groups.ringOf(home.projectId("billing"))).toEqual({
      id: ACME_ID,
      name: "Acme Research",
    });
    expect([home.heardBy("billing"), home.heardBy("storefront")]).toEqual([["deploy"], ["deploy"]]);
    expect(home.cards.size).toBe(0);
  });

  // "A new organization no longer makes a group by itself."
  it("are made once, so an organization met later makes none", async () => {
    const home = await groupsHome();
    home.addProject("probe", "git@github.com:orbit-works/probe.git");
    await home.organizations.read();
    home.groups.carry();
    home.groups.reconcile();

    expect(home.groups.view().groups.map((group) => group.id)).toEqual([ACME_ID]);
    expect(home.groups.ringOf(home.projectId("probe"))).toBeUndefined();
    // It is still there to add to a group.
    expect(home.groups.view().organizations.map((each) => each.name)).toEqual([
      "Acme-Labs",
      "orbit-works",
    ]);
  });

  // "no saved rule is rewritten": an organization whose projects are all gone
  // may still hold one, which a start that cannot read Knowledge cannot tell.
  it("keep an organization with no projects while Knowledge cannot be read", async () => {
    const orbit = "github.com/orbit-works";
    const met = (settings: SettingsStore) =>
      settings.setProjectOwners({
        ...settings.getProjectOwners(),
        [orbit]: { kind: "organization", login: "orbit-works" },
      });
    const ids = (home: Awaited<ReturnType<typeof groupsHome>>) =>
      home.groups.view().groups.map((group) => group.id);

    expect(ids(await groupsHome({ before: met, knowledgeReads: false }))).toEqual([ACME_ID, orbit]);
    expect(ids(await groupsHome({ before: met }))).toEqual([ACME_ID]);
  });

  // A window from before groups names an organization's group by its own request.
  it("take a name from an older window, and give the owner's name back", async () => {
    const home = await groupsHome();
    const handlers = projectHandlers({
      projectGroups: home.groups,
      projectOrganizations: home.organizations,
    } as unknown as Parameters<typeof projectHandlers>[0]);
    home.keepRule("deploy", ACME);

    expect(handlers["inf:projects:name-organization"](ACME_ID, "Acme Research")).toEqual({
      id: ACME_ID,
      name: "Acme Research",
      was: "Acme-Labs",
    });
    expect(home.groups.ringOf(home.projectId("billing"))?.name).toBe("Acme Research");
    handlers["inf:projects:name-organization"](ACME_ID, null);
    expect(home.groups.ringOf(home.projectId("billing"))?.name).toBe("Acme-Labs");
    expect(home.heardBy("billing")).toEqual(["deploy"]);
  });
});

describe("a group made by hand", () => {
  // "a hand-made group ... rings on Home and a rule kept for it reaches those three and no fourth"
  it("rings its projects, and hands its rules to them alone", async () => {
    const home = await groupsHome();
    home.groups.change({
      op: "add",
      name: "Hobby",
      projects: ["garden", "radio", "tides"].map(home.projectId),
    });
    home.keepRule("hobby-deploys", made(home, "Hobby").scope);

    for (const name of ["garden", "radio", "tides"]) {
      expect(home.groups.ringOf(home.projectId(name))?.name).toBe("Hobby");
      expect(home.heardBy(name)).toEqual(["hobby-deploys"]);
    }
    expect(home.crewOf("billing")).toEqual([]);
    expect(home.groups.ringOf(home.projectId("billing"))?.name).toBe("Acme-Labs");
  });

  // "One addition updates every group around it. That same addition can hand out rules from several groups."
  it("can hold another group, whose later projects read the rules of both", async () => {
    const home = await groupsHome();
    home.groups.change({ op: "add", name: "Hobby", projects: [home.projectId("garden")] });
    const hobby = made(home, "Hobby");
    home.groups.change({
      op: "add",
      name: "Everything I run",
      groups: [hobby.id],
      projects: [home.projectId("tides")],
    });
    const outer = made(home, "Everything I run");
    home.keepRule("inner", hobby.scope);
    home.keepRule("outer", outer.scope);

    const join = {
      op: "change" as const,
      id: hobby.id,
      projects: ["garden", "radio"].map(home.projectId),
    };
    expect(home.groups.preview(join).shifts).toEqual([
      {
        project: { id: home.projectId("radio"), name: "radio" },
        shift: "starts",
        rules: [
          { id: "inner", title: "Rule inner" },
          { id: "outer", title: "Rule outer" },
        ],
      },
    ]);
    home.groups.change(join, { heard: { from: "card", card: "card-join" } });
    expect(home.heardBy("radio").sort()).toEqual(["inner", "outer"]);
    expect(home.heardBy("tides")).toEqual(["outer"]);
    // Home rings the group inside, never both.
    expect(home.groups.ringOf(home.projectId("radio"))?.name).toBe("Hobby");
    expect(home.groups.ringOf(home.projectId("tides"))?.name).toBe("Everything I run");

    // "Loops refused."
    expect(() =>
      home.groups.change(
        { op: "change", id: hobby.id, groups: [outer.id] },
        { heard: { from: "card", card: "card-loop" } },
      ),
    ).toThrow("inside itself");
  });
});

describe("a yes when a group changes", () => {
  // "Settings lists the rules a project starts or stops reading before Save."
  it("is saved from Settings only on the rules it showed", async () => {
    const home = await groupsHome();
    const change = {
      op: "change" as const,
      id: ACME_ID,
      projects: [home.projectId("garden")],
    };
    home.keepRule("deploy", ACME, "Deploy on green");
    const shown = home.groups.preview(change);
    expect(shown.shifts).toMatchObject([
      { project: { name: "garden" }, shift: "starts", rules: [{ title: "Deploy on green" }] },
    ]);

    // A second rule arrives while the first list is on screen.
    home.keepRule("restart", ACME, "Restart the server");
    const heard = { from: "window" as const };
    expect(() => home.groups.change(change, { heard, shown: shown.digest })).toThrow(
      "changed since they were shown",
    );
    expect(home.crewOf("garden")).toEqual([]);

    // The same titles, and one now permits something else.
    const reworded = home.groups.preview(change);
    home.rewordRule("restart", "Restart any server, production too.");
    expect(() => home.groups.change(change, { heard, shown: reworded.digest })).toThrow(
      "changed since they were shown",
    );

    // Settings lists the rules without the name being typed, which moves none.
    home.groups.change(
      { ...change, name: "Acme and garden" },
      { heard, shown: home.groups.preview(change).digest },
    );
    expect(home.heardBy("garden").sort()).toEqual(["deploy", "restart"]);
    expect(home.groups.view().groups[0]?.name).toBe("Acme and garden");
  });

  // "the first mate's change to a group holding rules needs the person's cited words or click"
  it("moves by the first mate only on the person's words, and freely while no rule rests on it", async () => {
    const home = await groupsHome();
    home.groups.change({ op: "add", name: "Hobby", projects: [home.projectId("garden")] });
    const hobby = made(home, "Hobby");
    const join = {
      op: "change" as const,
      id: hobby.id,
      projects: ["garden", "radio"].map(home.projectId),
    };
    home.groups.change(join);
    home.keepRule("hobby-deploys", hobby.scope, "Deploy hobby projects");

    const leave = { ...join, projects: [home.projectId("garden")] };
    expect(() => home.groups.change(leave)).toThrow("Deploy hobby projects");
    expect(home.heardBy("radio")).toEqual(["hobby-deploys"]);
    home.groups.change(leave, { heard: { from: "card", card: "card-leave" } });
    expect(home.crewOf("radio")).toEqual([]);
  });

  // "a group holding rules cannot be deleted"
  it("keeps a group that holds rules from being deleted", async () => {
    const home = await groupsHome();
    home.keepRule("deploy", ACME, "Deploy on green");
    const remove = { op: "remove" as const, id: ACME_ID };
    const words = { heard: { from: "card" as const, card: "card-delete" } };
    expect(() => home.groups.change(remove, words)).toThrow("Deploy on green");
    expect(home.heardBy("billing")).toEqual(["deploy"]);

    home.knowledge.directions.change({ op: "retire", id: "deploy", reason: "Over." });
    home.groups.change(remove, words);
    expect(home.groups.view().groups).toEqual([]);
    expect(home.groups.ringOf(home.projectId("billing"))).toBeUndefined();
  });

  // Moving a repository changes who holds a yes too: the plan's "no project
  // gains or loses one without your click or your own words".
  it("names the rules a repository starts or stops reading when it moves", async () => {
    const home = await groupsHome();
    home.groups.change({ op: "add", name: "Hobby", projects: [home.projectId("garden")] });
    home.keepRule("deploy", ACME, "Deploy on green");
    home.keepRule("hobby-deploys", made(home, "Hobby").scope, "Deploy hobby projects");

    const storefront = home.tasks.projects.get(home.projectId("storefront"));
    if (!storefront) throw new Error("storefront is gone.");
    const move = home.repos.planMove(["repo-garden"], storefront.key);
    const shown = home.groups.previewMove(move);
    expect(shown.shifts).toEqual([
      {
        project: { id: "repo-garden", name: "garden" },
        shift: "starts",
        rules: [{ id: "deploy", title: "Deploy on green" }],
      },
      {
        project: { id: "repo-garden", name: "garden" },
        shift: "stops",
        rules: [{ id: "hobby-deploys", title: "Deploy hobby projects" }],
      },
    ]);

    // New words under the same title are not the ones the person was shown.
    home.rewordRule("deploy", "Deploy on green, production too.");
    const reworded = home.groups.previewMove(move);
    expect(reworded.shifts).toEqual(shown.shifts);
    expect(reworded.digest).not.toBe(shown.digest);
  });

  it("refuses a move between groups while Knowledge cannot be read, and lets any other go", async () => {
    const home = await groupsHome();
    home.groups.change({ op: "add", name: "Hobby", projects: [home.projectId("garden")] });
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
    expect(home.card()?.title).toBe("Let permissions from Acme-Labs count in ledger?");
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

  // "a project it loses keeps them until the person answers"
  it("keeps the rules when it leaves the organization, until the person answers", async () => {
    const home = await groupsHome();
    home.keepRule("deploy", ACME, "Deploy on green");
    home.repos.configure("repo-storefront", { origin: "git@github.com:robin/storefront.git" });
    home.groups.reconcile();
    expect(home.heardBy("storefront")).toEqual(["deploy"]);
    expect(home.card()?.title).toBe("Take storefront out of Acme-Labs?");

    home.press("apply");
    expect(home.crewOf("storefront")).toEqual([]);
    expect(home.crewOf("billing")).toEqual(["deploy"]);
  });

  it("stays in by hand when the person keeps it", async () => {
    const home = await groupsHome();
    home.keepRule("deploy", ACME);
    home.repos.configure("repo-storefront", { origin: "git@github.com:robin/storefront.git" });
    home.groups.reconcile();
    home.press("decline");
    expect(home.heardBy("storefront")).toEqual(["deploy"]);
    expect(home.groups.view().groups[0]?.projects).toEqual([home.projectId("storefront")]);
    expect(home.cards.size).toBe(0);
  });
});

// The captain: "Can we get project groups an icon as well?" (docs/crew-orbits.md, "Project groups").
describe("a group's icon", () => {
  const LOGO = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x02]);

  /** `drawing` runs while the computer's picture reader draws the logo. */
  async function iconsHome(drawing: () => void = () => {}) {
    const home = await groupsHome();
    const { projects } = home.tasks;
    const icons = new ProjectIcons({
      projects,
      repos: home.repos,
      probe: async () => {
        drawing();
        return { ok: true, width: 256, height: 256, durationMs: 0, png: LOGO };
      },
      changed: () => {},
      groups: { nameOf: (id) => home.groups.nameOf(id), changed: () => {} },
      shown: () => true,
      tell: () => {},
    });
    const file = join(scratchDir("infinitary-group-icon-"), "logo.png");
    writeFileSync(file, LOGO);
    /** The icon Home draws in the ring round a project, as the board carries it. */
    const inRingOf = (name: string) =>
      projectViews(
        {
          tasks: home.tasks,
          repos: home.repos,
          groupOf: (id: string) => home.groups.ringOf(id),
          cards: undefined,
        } as unknown as Parameters<typeof projectViews>[0],
        [],
        0,
        () => {
          throw new Error("No task is read.");
        },
      ).find((project) => project.name === name)?.organization?.icon;
    return { ...home, icons, file, inRingOf };
  }

  // "deleting the group clears its row"
  it("reaches the board and Settings, and goes with the group", async () => {
    const { groups, icons, file, inRingOf } = await iconsHome();

    await icons.set(groupIconKey(ACME_ID), { path: file });
    const hash = inRingOf("billing") ?? "";
    expect(icons.read(hash)).toEqual({ png: LOGO.toString("base64") });
    expect(inRingOf("storefront")).toBe(hash);
    expect(inRingOf("garden")).toBeUndefined();
    expect(groups.view().groups[0]?.icon).toBe(hash);

    groups.change({ op: "remove", id: ACME_ID });
    expect(icons.read(hash)).toBeNull();
  });

  it("is not kept for a group deleted while its picture was drawn", async () => {
    const home = await iconsHome(() => home.groups.change({ op: "remove", id: ACME_ID }));

    await expect(
      home.icons.set(groupIconKey(ACME_ID), { data: LOGO.toString("base64") }),
    ).rejects.toThrow("That project group is not here.");
    expect(home.tasks.projects.icons.hashes().size).toBe(0);
  });

  // "project-icon accepts groupId instead of projectId"
  it("is set and cleared by the first mate under groupId, with a line only for a change", async () => {
    const { icons, file, groups } = await iconsHome();
    const action = ACTIONS["project-icon"];
    const act = async (picture: string | null) => {
      const value = action.value.parse({ groupId: ACME_ID, file: picture }) as Record<
        string,
        unknown
      >;
      const args = action.toRequest(value, null, (path) => path);
      const answer = await icons.set(...(args as Parameters<ProjectIcons["set"]>));
      const said = action.trailOf?.(args, answer, []);
      return said ? action.done(said) : null;
    };

    await expect(act("public/logo.png")).rejects.toThrow("Give the whole path of a picture.");
    expect(await act(file)).toBe("Set the icon of Acme-Labs");
    expect(groups.view().groups[0]?.icon).toBeDefined();
    expect(await act(file)).toBeNull();
    expect(await act(null)).toBe("Cleared the icon of Acme-Labs");
    expect(groups.view().groups[0]?.icon).toBeUndefined();
    expect(action.value.safeParse({ projectId: "p", groupId: ACME_ID, file }).success).toBe(false);
  });
});
