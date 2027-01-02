import type { DeviceView } from "@shared/devices";
import type { FmEvent } from "@shared/events";
import { describe, expect, it } from "vitest";
import { pickFrom, seededRandom } from "../../../../../tests/helpers/seededRandom";
import { CLUSTER_LAYOUT, ComputerOrbits, HOME_COMPUTER } from "./computers";
import {
  builtInProject,
  type CrewGroupingInput,
  type GroupProject,
  groupOf,
  groupPlanOf,
} from "./crewGroups";
import { applyCrewEvent } from "./crewSignal";
import { lightFrame, OUT_OF_FOCUS_LIGHT, restedLight } from "./focusLight";
import type { OrbitFrame } from "./orbit";
import { SEATS_PER_PAGE } from "./projectSeats";
import { frameScene, sceneReach } from "./sceneFrame";

// Grouping the crew animation (docs/crew-orbits.md, "Grouping the crew"), as
// the captain approved it on INF-6955: the middle ring holds the only project
// of their own with crew, else the focused one; "the default built-in
// projects should always stay with first mate"; an away computer's crew keep
// its frozen group. INF-14053 adds "no grouping (everything grouped under the
// default first mate cluster)", where an away computer's crew keep their own
// dimmed group (the captain's answer A on its plan).

const PROJECTS: GroupProject[] = [
  { id: "scratch", name: "Scratch", builtIn: true },
  { id: "workspace", name: "Workspace", builtIn: true },
  { id: "website", name: "website", builtIn: false },
  { id: "shop", name: "shop", builtIn: false },
];
const PROJECT_OF: Record<string, string> = {
  "web-home": "website",
  "web-studio": "website",
  "shop-home": "shop",
  "shop-studio": "shop",
  "scratch-studio": "scratch",
  "workspace-home": "workspace",
  "web-away": "website",
};
const input = (focus: string | null = null): CrewGroupingInput => ({
  grouping: "project",
  projects: PROJECTS,
  projectOf: (id) => PROJECT_OF[id],
  focus,
});
const crewAt = (id: string) => ({
  id,
  computer: id.endsWith("-home") ? HOME_COMPUTER : id.endsWith("-studio") ? "studio" : "away-mac",
  away: id.endsWith("-away"),
});
const groupsOf = (focus: string | null, ids: string[]) => {
  const crew = ids.map(crewAt);
  const plan = groupPlanOf(input(focus), crew);
  if (!plan) throw new Error("Expected a plan");
  return {
    plan,
    groups: Object.fromEntries(crew.map((cm) => [cm.id, groupOf(plan, input(focus), cm)])),
  };
};

describe("the group rule", () => {
  it("names Scratch and the app's own workspace built in, as the project pill does", () => {
    expect(builtInProject({ repo: null })).toBe(true);
    expect(builtInProject({ repo: { kind: "personal" } })).toBe(true);
    expect(builtInProject({ repo: { kind: "project" } })).toBe(false);
    expect(builtInProject({ repo: {} })).toBe(false);
  });

  it("groups by computer while the switch is off", () => {
    expect(groupPlanOf({ ...input(), grouping: "computer" }, [crewAt("web-home")])).toBeNull();
  });

  it("seats the only project of the person's own with crew, and the built-in ones, with the first mate", () => {
    const { plan, groups } = groupsOf(null, [
      "web-home",
      "web-studio",
      "scratch-studio",
      "workspace-home",
    ]);
    expect(plan).toEqual({ none: false, middle: "website", groups: [] });
    expect(new Set(Object.values(groups))).toEqual(new Set([HOME_COMPUTER]));
  });

  it("gives each of two projects a group in the board's order, with nothing focused", () => {
    const { plan, groups } = groupsOf(null, ["shop-home", "web-studio", "scratch-studio"]);
    expect(plan).toEqual({
      none: false,
      middle: null,
      groups: [
        { id: "project:website", name: "website" },
        { id: "project:shop", name: "shop" },
      ],
    });
    expect(groups).toEqual({
      "shop-home": "project:shop",
      "web-studio": "project:website",
      "scratch-studio": HOME_COMPUTER,
    });
  });

  it("seats the focused project with the first mate, but never a built-in one", () => {
    expect(groupsOf("shop", ["web-home", "shop-studio"]).groups).toEqual({
      "web-home": "project:website",
      "shop-studio": HOME_COMPUTER,
    });
    expect(groupsOf("scratch", ["web-home", "shop-studio"]).plan.middle).toBeNull();
  });

  it("keeps an away computer's crew in that computer's group", () => {
    const { groups } = groupsOf(null, ["web-home", "shop-studio", "web-away"]);
    expect(groups["web-away"]).toBe("away-mac");
  });

  // A crewmate's spawn reaches the stage before its board row, so a start
  // must not regroup everyone else.
  it("keeps a crewmate whose project the board does not name yet in its computer's group, and the others in theirs", () => {
    const starting = {
      ...input(),
      projectOf: (id: string) => (id === "shop-studio" ? undefined : PROJECT_OF[id]),
    };
    const crew = [crewAt("web-home"), crewAt("shop-home"), crewAt("shop-studio")];
    const plan = groupPlanOf(starting, crew);
    if (!plan) throw new Error("Expected a plan");
    expect(crew.map((cm) => groupOf(plan, starting, cm))).toEqual([
      "project:website",
      "project:shop",
      "studio",
    ]);
  });

  it("groups by computer while the board names no projects", () => {
    expect(groupPlanOf({ ...input(), projects: [] }, [crewAt("web-home")])).toBeNull();
  });

  it("seats every crewmate in reach with the first mate under No grouping, whatever its project or computer", () => {
    const none = { ...input("shop"), grouping: "none" as const };
    const crew = ["web-home", "web-studio", "shop-studio", "scratch-studio", "unnamed-studio"].map(
      crewAt,
    );
    const plan = groupPlanOf(none, crew);
    expect(plan).toEqual({ none: true, middle: null, groups: [] });
    if (!plan) throw new Error("Expected a plan");
    expect(crew.map((cm) => groupOf(plan, none, cm))).toEqual([
      "home",
      "home",
      "home",
      "home",
      "home",
    ]);
  });

  it("settles No grouping before the board names any project", () => {
    expect(
      groupPlanOf({ ...input(), grouping: "none", projects: [] }, [crewAt("web-studio")]),
    ).toEqual({ none: true, middle: null, groups: [] });
  });

  it("keeps an away computer's crew in that computer's group under No grouping", () => {
    const none = { ...input(), grouping: "none" as const };
    const plan = groupPlanOf(none, [crewAt("web-home"), crewAt("web-away")]);
    if (!plan) throw new Error("Expected a plan");
    expect(groupOf(plan, none, crewAt("web-away"))).toBe("away-mac");
  });
});

const device = (id: string, patch: Partial<DeviceView> = {}): DeviceView => ({
  id,
  kind: "work",
  name: `Computer ${id}`,
  pairedAt: id === "studio" ? 1 : 2,
  inReach: true,
  ...patch,
});
function stage(ids: string[], focus: string | null = null, grouping = input(focus)) {
  const model = new ComputerOrbits(0);
  model.configure([device("studio"), device("away-mac", { inReach: false })]);
  for (const id of ids) {
    const at = crewAt(id).computer;
    model.setPlacement(id, at === HOME_COMPUTER ? null : at);
    model.spawn(id, "working", 0, true, "high");
  }
  model.settleBootRoster(0);
  model.setGrouping(grouping);
  return model;
}
// A stage on one ring draws its frame unclustered, naming no computer for
// anyone, which is the first mate's ring; a crewmate missing from the frame
// reads "not drawn", never that ring.
const drawnIn = (frame: OrbitFrame, id: string) => {
  const crewmate = frame.crew.find((c) => c.id === id);
  return crewmate ? (crewmate.computerId ?? HOME_COMPUTER) : "not drawn";
};
const clusterOf = (model: ComputerOrbits, id: string) => drawnIn(model.update(0, true), id);

describe("the stage grouped by project", () => {
  it("draws one project's crew from two computers in one group named for the project", () => {
    const model = stage(["web-home", "web-studio", "shop-home"]);
    expect(clusterOf(model, "web-home")).toBe("project:website");
    expect(clusterOf(model, "web-studio")).toBe("project:website");
    expect(clusterOf(model, "shop-home")).toBe("project:shop");
    expect(model.clusters().map((c) => [c.id, c.name])).toEqual([
      [HOME_COMPUTER, ""],
      ["project:website", "website"],
      ["project:shop", "shop"],
    ]);
  });

  // The captain's answer on the review of INF-6955's build: the first mate's
  // ring is named for the project sitting there, else it has no name.
  it("names the first mate's ring for the middle project sitting there, and leaves it unnamed with none", () => {
    const labels = (model: ComputerOrbits) => {
      model.update(0, true);
      return model.labeled().map((c) => [c.id, c.name]);
    };
    const focused = stage(["web-home", "shop-studio", "scratch-studio"], "shop");
    expect(labels(focused)).toEqual([
      [HOME_COMPUTER, "shop"],
      ["project:website", "website"],
    ]);
    const none = stage(["web-home", "shop-studio", "scratch-studio"]);
    expect(labels(none)).toEqual([
      ["project:website", "website"],
      ["project:shop", "shop"],
    ]);
    const empty = stage(["web-home", "scratch-studio"], "shop");
    expect(labels(empty)).toEqual([]);
    // The focused project is the middle one while two others have crew, but
    // none of its own crew are on the stage, so nothing of it sits in the ring.
    const docs = { id: "docs", name: "docs", builtIn: false };
    const unseated = stage(["web-home", "shop-studio", "scratch-studio"], null, {
      ...input("docs"),
      projects: [...PROJECTS, docs],
    });
    expect(labels(unseated)).toEqual([
      ["project:website", "website"],
      ["project:shop", "shop"],
    ]);
  });

  it("keeps an away computer's frozen group beside the project groups", () => {
    const model = stage(["web-home", "shop-studio", "web-away"]);
    const away = model.clusters().find((c) => c.id === "away-mac");
    expect(away).toMatchObject({ name: "Computer away-mac", reachable: false });
    expect(clusterOf(model, "web-away")).toBe("away-mac");
  });

  // The captain, on INF-589's row 32: "let's just keep it simple and upstream".
  // Upstream's crew animation shows five other computers a page, so twelve
  // projects take three pages in any window, losing nobody.
  it("pages twelve project groups five at a time in any window", () => {
    const names = [
      "website",
      "shop",
      "docs",
      "mobile-app",
      "billing",
      "analytics",
      "design-system",
      "search",
      "mail",
      "calendar",
      "photos",
      "notes",
    ];
    const model = stage(
      names.map((name) => `${name}-home`),
      null,
      {
        ...input(),
        projects: names.map((name) => ({ id: name, name, builtIn: false })),
        projectOf: (id) => id.replace(/-home$/, ""),
      },
    );
    const onPage = (page: number) => {
      model.setPage(page);
      const crew = model.update(0, true).crew.map((c) => c.id);
      return { groups: model.clusters().map((c) => c.name), crew };
    };
    for (const [width, height] of [
      [1440, 676],
      [640, 400],
    ] as const) {
      model.setBox(width, height);
      expect(model.pages).toBe(3);
      expect(onPage(0).groups.slice(1)).toEqual(names.slice(0, 5));
      expect(onPage(1).groups.slice(1)).toEqual(names.slice(5, 10));
      expect(onPage(2).groups.slice(1)).toEqual(names.slice(10));
    }
    const drawn = new Set([0, 1, 2].flatMap((page) => onPage(page).crew));
    expect([...drawn].sort()).toEqual(names.map((name) => `${name}-home`).sort());
  });

  // Project rings on the desktop never turn, with no setting, while the crew
  // still circle each project (the choice made when the orbit settings were
  // removed). The scene's size holds too, so nothing zooms as the crew circle.
  it("holds the ring round the first mate and a group's ring still, without zooming", () => {
    const names = ["a", "b", "c", "d", "e"];
    const pair = { id: "github.com/pair", name: "Pair" };
    const model = stage(
      names.map((name) => `${name}-home`),
      null,
      {
        ...input(),
        projects: names.map((name) => ({
          id: name,
          name,
          builtIn: false,
          ...(name < "c" ? { organization: pair } : {}),
        })),
        projectOf: (id) => id.replace(/-home$/, ""),
      },
    );
    model.setBox(1792, 848);
    /** Degrees round a ring on the crew's plane, which tilts 42 degrees and leans -0.42 rad. */
    const degrees = (x: number, y: number) =>
      (Math.atan2(
        (y * Math.cos(-0.42) - x * Math.sin(-0.42)) / Math.cos((42 * Math.PI) / 180),
        x * Math.cos(-0.42) + y * Math.sin(-0.42),
      ) *
        180) /
      Math.PI;
    const read = (now: number, settled = false) => {
      const frame = model.update(now, settled);
      const at = (id: string) => {
        const found = model.clusters().find((c) => c.id === `project:${id}`);
        if (!found) throw new Error(`${id} is not on the stage`);
        return found;
      };
      const [path, mark] = [frame.projectPath, frame.organizations?.[0]];
      if (!path || !mark) throw new Error("no ring was drawn");
      return {
        ring: degrees(at("c").x / path.across, at("c").y / path.down),
        group: degrees(at("a").x - mark.x, at("a").y - mark.y),
        scene: { ...frame.scene, ...sceneReach(frame) },
      };
    };
    const start = read(0, true);
    const scenes = new Set([JSON.stringify(start.scene)]);
    for (let now = 50; now < 20_000; now += 50) scenes.add(JSON.stringify(read(now).scene));
    const end = read(20_000);
    expect(scenes.size).toBe(1);
    const turned = (from: number, to: number) => ((to - from + 540) % 360) - 180;
    expect(turned(start.ring, end.ring)).toBeCloseTo(0, 6);
    expect(turned(start.group, end.group)).toBeCloseTo(0, 6);
    const still = read(30_000, true);
    expect(still.ring).toBeCloseTo(end.ring, 9);
    expect(still.group).toBeCloseTo(end.group, 9);
  });

  it("keeps a starting crewmate on its computer's group until the board names its project", () => {
    const starting = {
      ...input(),
      projectOf: (id: string) => (id === "shop-studio" ? undefined : PROJECT_OF[id]),
    };
    const model = stage(["web-home", "shop-home", "shop-studio"], null, starting);
    expect(clusterOf(model, "web-home")).toBe("project:website");
    expect(clusterOf(model, "shop-studio")).toBe("studio");
    expect(model.clusters().map((c) => c.id)).toEqual([
      HOME_COMPUTER,
      "project:website",
      "project:shop",
      "studio",
    ]);
    model.setGrouping(input());
    expect(clusterOf(model, "shop-studio")).toBe("project:shop");
  });

  // The captain's report (INF-7762): grouped by project, a new crewmate
  // seemed to start for a split second and vanish, shifting the whole stage.
  // Its start's change reaches the stage before the board names its project.
  it.each([
    {
      roster: ["web-home", "shop-home"],
      seat: "project:website",
      groups: ["project:website", "project:shop"],
    },
    { roster: ["web-home"], seat: HOME_COMPUTER, groups: [] },
  ])(
    "seats a starting crewmate in its project's group from its start's change, before the board names it ($seat)",
    ({ roster, seat, groups }) => {
      const model = stage(roster, null, {
        ...input(),
        projectOf: (id) => (id === "web-studio" ? undefined : PROJECT_OF[id]),
      });
      model.update(0, true);
      const start: FmEvent = {
        type: "task_changed",
        taskId: "web-studio",
        key: "WEB-2",
        kind: "work",
        status: "active",
        from: null,
        activity: "starting",
        tier: null,
        reviewOf: null,
        executionDeviceId: "studio",
        projectId: "website",
        closedReason: null,
        seq: 2,
      };
      applyCrewEvent(model, start, 16);
      for (let now = 16; now < 400; now += 16) {
        expect(model.update(now).crew.some((c) => c.id === "web-studio")).toBe(true);
        expect(model.groupOf("web-studio")).toBe(seat);
        expect(model.clusters().map((c) => c.id)).toEqual(
          groups.length ? [HOME_COMPUTER, ...groups] : [],
        );
      }
    },
  );

  it("draws one project's crew on the first mate's own ring alone, as a stage of one computer", () => {
    const model = stage(["web-home", "web-studio"]);
    expect(model.multiple).toBe(false);
    expect(model.clusters()).toEqual([]);
    expect(model.groupOf("web-studio")).toBe(HOME_COMPUTER);
  });

  it("draws a program whose parts run on two computers once, in its project's group", () => {
    const model = stage(["web-home", "web-studio", "shop-home"]);
    const parts = ["web-home", "web-studio"].map((id) => ({ id, state: "live" as const }));
    model.setPrograms([{ id: "program", state: "live", parts }], 0);
    expect(model.update(0, true).programs.filter((p) => p.id === "program")).toHaveLength(1);
    model.setGrouping(null);
    expect(model.update(0, true).programs.filter((p) => p.id === "program")).toHaveLength(2);
  });

  // The approved plan keeps the fall home's path and trip, so the cue must
  // reach the first mate once it lands.
  it("keeps a project group on the stage until its last crewmate's fall home lands", () => {
    const model = stage(["web-home", "shop-home", "shop-studio"]);
    model.update(0);
    model.takeCues();
    model.leave("web-home", "home", 16);
    expect(model.clusters().some((c) => c.id === "project:website")).toBe(true);
    const cues = [];
    for (let now = 32; now < 2000; now += 16) {
      model.update(now);
      cues.push(...model.takeCues());
    }
    expect(model.has("web-home")).toBe(false);
    expect(cues).toContainEqual({ kind: "receive" });
  });

  // The approved plan: "The spark and the fall home keep the remote path and
  // trip". A closing task's board row goes before its leave arrives.
  it("keeps a crewmate in its project group when the board stops naming it, so it falls home from there", () => {
    const model = stage(["web-home", "shop-home", "shop-studio"]);
    model.update(0);
    model.takeCues();
    model.setGrouping({
      ...input(),
      projectOf: (id) => (id === "web-home" ? undefined : PROJECT_OF[id]),
    });
    expect(clusterOf(model, "web-home")).toBe("project:website");
    model.leave("web-home", "home", 16);
    expect(model.clusters().some((c) => c.id === "project:website")).toBe(true);
    const cues = [];
    for (let now = 32; now < 2000; now += 16) {
      model.update(now);
      cues.push(...model.takeCues());
    }
    expect(model.has("web-home")).toBe(false);
    expect(cues).toContainEqual({ kind: "receive" });
  });

  // A start's spawn can reach the stage before its placement and its board
  // row: a crewmate the board never named follows its placement to its
  // computer's group.
  it("moves a crewmate the board has not named yet to its computer's group when its placement arrives", () => {
    const model = stage(["web-home", "shop-home"]);
    model.setGrouping({
      ...input(),
      projectOf: (id) => (id === "web-studio" ? undefined : PROJECT_OF[id]),
    });
    model.spawn("web-studio", "working", 0, false, "high");
    expect(model.isHome("web-studio")).toBe(true);
    model.setPlacement("web-studio", "studio");
    expect(clusterOf(model, "web-studio")).toBe("studio");
  });

  // The same plan sentence for the first mate's ring: a built-in project's
  // crewmate and the focused middle project's, both on another computer.
  it.each(["scratch-studio", "web-studio"])(
    "keeps %s on the first mate's ring when the board stops naming it, so it falls home from there",
    (closing) => {
      const model = stage(["scratch-studio", "web-studio", "web-home", "shop-home"], "website");
      model.update(0);
      model.takeCues();
      expect(clusterOf(model, closing)).toBe(HOME_COMPUTER);
      model.setGrouping({
        ...input("website"),
        projectOf: (id) => (id === closing ? undefined : PROJECT_OF[id]),
      });
      expect(clusterOf(model, closing)).toBe(HOME_COMPUTER);
      model.leave(closing, "home", 16);
      expect(model.clusters().some((c) => c.id === "studio")).toBe(false);
      const cues = [];
      for (let now = 32; now < 2000; now += 16) {
        model.update(now);
        cues.push(...model.takeCues());
      }
      expect(model.has(closing)).toBe(false);
      expect(cues).toContainEqual({ kind: "receive" });
    },
  );

  // The captain's report on INF-7599: after picking a project, crew waiting on
  // checks or the batch glowed as working until each task next changed.
  it("keeps each moved crewmate's wait when picking a project moves it to the first mate's ring", () => {
    const model = stage(["web-home", "web-studio", "shop-home"]);
    model.setWait("web-home", "checks");
    model.setWait("web-studio", "batch");
    const look = (id: string) => {
      const c = model.update(0, true).crew.find((each) => each.id === id);
      return { group: c?.computerId, work: c?.work, wait: c?.wait, batch: c?.batch === true };
    };
    expect(look("web-home")).toEqual({ group: "project:website", work: 0, wait: 1, batch: false });
    expect(look("web-studio")).toEqual({ group: "project:website", work: 0, wait: 1, batch: true });
    model.setGrouping(input("website"));
    expect(look("web-home")).toEqual({ group: HOME_COMPUTER, work: 0, wait: 1, batch: false });
    expect(look("web-studio")).toEqual({ group: HOME_COMPUTER, work: 0, wait: 1, batch: true });
  });

  it("goes back to each computer's group when the switch turns off", () => {
    const model = stage(["web-home", "web-studio", "shop-home"]);
    model.setGrouping(null);
    expect(clusterOf(model, "web-studio")).toBe("studio");
    expect(clusterOf(model, "web-home")).toBe(HOME_COMPUTER);
  });

  it("lights the rested crewmate's computer's crew across every group", () => {
    const model = stage(["web-home", "shop-home", "web-studio"]);
    const frame = model.update(0, true);
    const lit = lightFrame(
      frame,
      restedLight({ project: null, projectOf: (id) => PROJECT_OF[id] }, "web-studio", (id) =>
        model.computerOf(id),
      ),
      new Map(),
      0,
      0,
    );
    const alpha = (f: typeof frame, id: string) =>
      f.crew.find((c) => c.id === id)?.alpha ?? Number.NaN;
    expect(alpha(lit, "web-studio")).toBe(alpha(frame, "web-studio"));
    expect(alpha(lit, "web-home")).toBeCloseTo(alpha(frame, "web-home") * OUT_OF_FOCUS_LIGHT);
    expect(alpha(lit, "shop-home")).toBeCloseTo(alpha(frame, "shop-home") * OUT_OF_FOCUS_LIGHT);
  });

  // Kun's design pass on the fork's features, row 46, which the captain
  // answered yes: "Drop the resting glow ... A sun glows only while its
  // project is lit".
  it("glows no sun at rest, and only the lit project's, easing in and out with its light", () => {
    const frame = stage(["web-home", "shop-home"]).update(0, true);
    const projectOf = (id: string) => PROJECT_OF[id];
    const state = new Map<string, number>();
    const glows = (project: string | null, elapsed: number, duration: number) =>
      Object.fromEntries(
        (lightFrame(frame, { project, projectOf }, state, elapsed, duration).suns ?? []).map(
          (sun) => [sun.projectId, sun.glow ?? 0],
        ),
      );
    expect(glows(null, 0, 360)).toEqual({ website: 0, shop: 0 });
    expect(glows("shop", 180, 360)).toEqual({ website: 0, shop: 0.5 });
    expect(glows("shop", 180, 360)).toEqual({ website: 0, shop: 1 });
    expect(glows(null, 180, 360)).toEqual({ website: 0, shop: 0.5 });
    expect(glows(null, 1, 0)).toEqual({ website: 0, shop: 0 });
  });

  // The captain's ask: Scratch workers orbiting in the center sit above other projects.
  it("orders center (Scratch) crew and programs after other projects' regardless of depth", () => {
    const model = stage([
      "web-home",
      "web-studio",
      "shop-home",
      "shop-studio",
      "scratch-studio",
      "workspace-home",
    ]);
    model.setPrograms(
      [
        { id: "prog-web", state: "live", parts: [{ id: "web-home", state: "live" }] },
        { id: "prog-scratch", state: "live", parts: [{ id: "scratch-studio", state: "live" }] },
      ],
      0,
    );
    const frame = model.update(0, true);
    const isHome = (id?: string) => id === HOME_COMPUTER;
    const firstHomeCrew = frame.crew.findIndex((c) => isHome(c.computerId));
    const lastOtherCrew = frame.crew.findLastIndex((c) => !isHome(c.computerId));
    expect(firstHomeCrew).toBeGreaterThan(lastOtherCrew);
    expect(lastOtherCrew).toBeGreaterThanOrEqual(0);
    // The approved plan for the tilted ring draws "nearer projects over farther
    // ones": website sits first, at the far end, and shop at the near one.
    const others = frame.crew.slice(0, firstHomeCrew);
    expect(others.map((c) => c.computerId)).toEqual([
      "project:website",
      "project:website",
      "project:shop",
      "project:shop",
    ]);
    // "Crew on a far project draw smaller and fainter, by the amounts upstream
    // uses for its own crew": 0.84 to 1.16 of their size, 0.68 to 1 of their light.
    const own = (c: (typeof others)[number]) => 23 * (0.84 + 0.32 * c.depth);
    expect(others.map((c) => c.size / own(c)).map((share) => Number(share.toFixed(4)))).toEqual([
      0.84, 0.84, 1.16, 1.16,
    ]);
    expect(others.map((c) => c.groupLight ?? 1)).toEqual([0.68, 0.68, 1, 1]);
    // Within a group and round the first mate, crew remain ordered far to near.
    for (const crew of [others.slice(0, 2), others.slice(2), frame.crew.slice(firstHomeCrew)]) {
      const depths = crew.map((c) => c.depth);
      expect(depths).toEqual([...depths].sort((a, b) => a - b));
    }
    // Programs carry their group id and follow the same order.
    const firstHomeProg = frame.programs.findIndex((p) => isHome(p.computerId));
    const lastOtherProg = frame.programs.findLastIndex((p) => !isHome(p.computerId));
    expect(firstHomeProg).toBeGreaterThan(lastOtherProg);
    expect(lastOtherProg).toBeGreaterThanOrEqual(0);
  });
});

// The captain's ask on INF-161: "when a new project worker is added the other
// project clusters shift too much position rather than shifting minimum needed
// to produce space, like workers around a project already do". The board lists
// projects in the order they were added, so docs, added second, gains its
// first crewmate after projects added later already have groups.
describe("a project joining the stage grouped by project", () => {
  const ADDED = [
    "website",
    "docs",
    "shop",
    "studio",
    "billing",
    "notes",
    "mail",
    "search",
    "maps",
    "music",
    "recipes",
    "travel",
    "games",
    "books",
    "weather",
    "news",
    "analytics",
    "calendar",
    "photos",
  ];
  const joining: CrewGroupingInput = {
    grouping: "project",
    projects: ADDED.map((id) => ({ id, name: id, builtIn: false })),
    projectOf: (id) => id.split("-")[0],
    focus: null,
  };
  function crewed(projects: string[]) {
    const model = new ComputerOrbits(0);
    for (const project of projects) {
      model.setPlacement(`${project}-1`, null);
      model.spawn(`${project}-1`, "working", 0, true, "high");
    }
    model.settleBootRoster(0);
    model.setGrouping(joining);
    return model;
  }
  // As a task's start reaches the stage: its project and placement, then its spark.
  function start(model: ComputerOrbits, project: string, now: number) {
    model.setProject(`${project}-1`, project);
    model.setPlacement(`${project}-1`, null);
    model.spawn(`${project}-1`, "working", now);
  }
  // Four seconds for a spark to land or a crewmate to fall home, then a still
  // frame, in which every group stands exactly on its seat.
  function settle(model: ComputerOrbits, from: number): number {
    for (let now = from; now <= from + 4000; now += 16) model.update(now);
    model.update(from + 4016, true);
    return from + 4016;
  }
  const groups = (model: ComputerOrbits) =>
    model
      .clusters()
      .filter((cluster) => cluster.id !== HOME_COMPUTER)
      .map((cluster) => ({ ...cluster, id: cluster.id.slice("project:".length) }));
  /** The page's groups in the order they stand round the ring, from the first of `from` still there. */
  const round = (model: ComputerOrbits, from: string) => {
    const path = model.update(settledAt, true).projectPath;
    if (!path) throw new Error("no ring was drawn");
    // On the ring unstretched and laid flat: the plan's lean of -0.42 rad and tilt of 42 degrees.
    const angle = ({ x, y }: { x: number; y: number }) => {
      const [u, v] = [x / path.across, y / path.down];
      return Math.atan2(
        (v * Math.cos(-0.42) - u * Math.sin(-0.42)) / Math.cos((42 * Math.PI) / 180),
        u * Math.cos(-0.42) + v * Math.sin(-0.42),
      );
    };
    const order = groups(model)
      .sort((p, q) => angle(p) - angle(q))
      .map(({ id }) => id);
    const first = order.indexOf(from);
    return [...order.slice(first), ...order.slice(0, first)];
  };
  let settledAt = 0;

  // The approved plan for the tilted ring: "Their order round the ring still
  // holds" when another project joins or leaves.
  it("keeps the groups' order round the ring when another joins or leaves", () => {
    const model = crewed(["website", "shop", "studio", "billing"]);
    settledAt = settle(model, 16);
    const kept = round(model, "website");
    expect([...kept].sort()).toEqual(["billing", "shop", "studio", "website"]);

    start(model, "docs", settledAt);
    settledAt = settle(model, settledAt);
    const joined = round(model, "website");
    expect(joined.filter((id) => id !== "docs")).toEqual(kept);
    expect(joined).toContain("docs");

    model.leave("shop-1", "home", settledAt);
    settledAt = settle(model, settledAt);
    expect(round(model, "website")).toEqual(joined.filter((id) => id !== "shop"));
  });

  // The rule a full page keeps: a project joining it goes on the next page,
  // and Next projects then Previous projects bring the full one back as it was.
  it("seats a project joining a full page on the next page, leaving the full one as it was", () => {
    const full = ADDED.filter((id) => id !== "docs").slice(0, SEATS_PER_PAGE);
    const model = crewed(full);
    settledAt = settle(model, 16);
    const before = round(model, "website");
    expect(before).toHaveLength(SEATS_PER_PAGE);
    expect(model.pages).toBe(1);

    start(model, "docs", settledAt);
    settledAt = settle(model, settledAt);
    expect(model.pages).toBe(2);
    expect(round(model, "website")).toEqual(before);
    model.setPage(1);
    settledAt = settle(model, settledAt);
    expect(groups(model).map(({ id }) => id)).toEqual(["docs"]);
    model.setPage(0);
    settledAt = settle(model, settledAt);
    expect(round(model, "website")).toEqual(before);
  });

  // A project leaving a full page lets the next page's first one in, after
  // those already there, also while the next page is the one on the stage.
  it("keeps the order of the groups that stayed when one leaves while the next page shows", () => {
    const model = crewed(ADDED);
    settledAt = settle(model, 16);
    const stayed = round(model, "website").filter((id) => id !== "docs");
    model.setPage(1);
    settledAt = settle(model, settledAt);
    expect(groups(model).map(({ id }) => id)).toEqual(["notes", "mail", "search", "maps", "music"]);

    model.leave("docs-1", "home", settledAt);
    settledAt = settle(model, settledAt);
    model.setPage(0);
    settledAt = settle(model, settledAt);
    expect(round(model, "website")).toEqual([...stayed, "notes"]);
  });

  // The captain's order for the ring: a slow travel that never jumps. A glide
  // to a new place carries on from where the group stood.
  it("glides each group to its new place when another joins, never jumping", () => {
    const model = crewed(["website", "shop", "studio", "billing"]);
    let now = settle(model, 16);
    let last = new Map(groups(model).map((c) => [c.id, c]));
    start(model, "docs", now);
    let farthest = 0;
    let moved = 0;
    for (const end = now + 3000; now < end; ) {
      now += 16;
      model.update(now);
      const next = new Map(groups(model).map((c) => [c.id, c]));
      for (const [id, c] of next) {
        const was = last.get(id);
        if (!was) continue;
        const step = Math.hypot(c.x - was.x, c.y - was.y);
        farthest = Math.max(farthest, step);
        moved += step;
      }
      last = next;
    }
    expect(moved).toBeGreaterThan(100);
    expect(farthest).toBeLessThan(15);
  });
});

// The captain's ask: "what I would want is the home animations to group
// projects by their organization", drawn as the plan they accepted: its own
// center, one seat for the whole organization, its name with it.
describe("projects of one organization", () => {
  const acme = { id: "github.com/acme", name: "Acme" };
  const board: GroupProject[] = [
    { id: "scratch", name: "Scratch", builtIn: true },
    { id: "website", name: "website", builtIn: false },
    { id: "wholesale", name: "wholesale", builtIn: false, organization: acme },
    { id: "shop", name: "shop", builtIn: false },
    { id: "returns", name: "returns", builtIn: false, organization: acme },
  ];
  const grouped = (focus: string | null = null): CrewGroupingInput => ({
    grouping: "project",
    projects: board,
    projectOf: (id) => id.split("-")[0],
    focus,
  });
  const HOME = ["website-home", "wholesale-home", "shop-home", "returns-home"];
  const at = (model: ComputerOrbits, project: string) => {
    const found = model.clusters().find((cluster) => cluster.id === `project:${project}`);
    if (!found) throw new Error(`${project} is not on the stage`);
    return found;
  };

  it("draws two busy ones as a named ring in one seat, clear of every other project", () => {
    const model = stage(HOME, null, grouped());
    const [mark, ...others] = model.update(0, true).organizations ?? [];
    expect(others).toEqual([]);
    if (!mark) throw new Error("no organization was drawn");
    expect(mark).toMatchObject({ name: "Acme", projectIds: ["wholesale", "returns"] });
    const [first, second] = [at(model, "wholesale"), at(model, "returns")];
    expect(first.y).toBeLessThan(mark.y);
    expect(second.y).toBeGreaterThan(mark.y);
    // A circle on the crew's own plane: laid flat, by its lean of -0.42 rad
    // and its tilt of 42 degrees, both centers stand the ring's radius out.
    for (const { x, y } of [first, second]) {
      const [dx, dy] = [x - mark.x, y - mark.y];
      const along = dx * Math.cos(-0.42) + dy * Math.sin(-0.42);
      const up = (dy * Math.cos(-0.42) - dx * Math.sin(-0.42)) / Math.cos((42 * Math.PI) / 180);
      expect(Math.hypot(along, up)).toBeCloseTo(mark.ring, 3);
    }
    for (const id of ["website", "shop"]) {
      const other = at(model, id);
      expect(Math.hypot(other.x - mark.x, other.y - mark.y)).toBeGreaterThan(
        mark.reach + other.radius,
      );
    }
  });

  it("draws no ring round one busy project, or when its other one sits with the first mate", () => {
    const alone = stage(["website-home", "wholesale-home", "shop-home"], null, grouped());
    expect(alone.update(0, true).organizations).toEqual([]);
    const focused = stage(HOME, "returns", grouped("returns"));
    expect(focused.update(0, true).organizations).toEqual([]);
  });

  it("brings a second project into the first one's seat, leaving the other projects where they were", () => {
    const model = stage(["website-home", "wholesale-home", "shop-home"], null, grouped());
    model.setBox(1600, 1100);
    model.update(0, true);
    const before = at(model, "wholesale");
    const side = (p: { x: number; y: number }) => [Math.sign(p.x), Math.sign(Math.round(p.y))];
    const kept = ["website", "shop"].map((id) => side(at(model, id)));
    model.setPlacement("returns-home", null);
    model.spawn("returns-home", "working", 0, true, "high");
    for (let now = 16; now <= 4000; now += 16) model.update(now);
    const [mark] = model.update(4016).organizations ?? [];
    expect(Math.sign(mark?.x ?? 0)).toBe(Math.sign(before.x));
    expect(["website", "shop"].map((id) => side(at(model, id)))).toEqual(kept);
  });

  it("leaves only its own projects lit while its name is rested on", () => {
    const frame = stage(HOME, null, grouped()).update(0, true);
    const { projectOf } = grouped();
    const lit = lightFrame(
      frame,
      { project: null, among: new Set(["wholesale", "returns"]), projectOf },
      new Map(),
      0,
      0,
    );
    expect(
      Object.fromEntries((lit.suns ?? []).map((sun) => [sun.projectId, sun.light ?? 1])),
    ).toEqual({
      website: OUT_OF_FOCUS_LIGHT,
      wholesale: 1,
      shop: OUT_OF_FOCUS_LIGHT,
      returns: 1,
    });
    const dimmed = lit.crew.filter((cm, i) => cm.alpha < (frame.crew[i]?.alpha ?? 0));
    expect(new Set(dimmed.map((cm) => projectOf(cm.id)))).toEqual(new Set(["website", "shop"]));
  });
});

// The captain's ask on INF-897: "mac mini worker animation also needs groups
// same way zm4's firstmates animation" (docs/crew-orbits.md, "By computer and
// project"). Each computer rings an organization of its own; its picture and
// name stay clear.
describe("an organization by computer and then project", () => {
  const acme = { id: "github.com/acme", name: "acme" };
  const board: GroupProject[] = [
    { id: "web", name: "Web", builtIn: false, organization: acme },
    { id: "shop", name: "Shop", builtIn: false, organization: acme },
    { id: "docs", name: "Docs", builtIn: false },
  ];
  const grouping: CrewGroupingInput = {
    grouping: "computer-project",
    projects: board,
    projectOf: (id) => id.split("-")[0],
    focus: null,
  };
  const HOME = ["web-home", "shop-home", "docs-home"];
  const BOTH = [...HOME, "web-studio", "shop-studio", "docs-studio"];
  const at = (model: ComputerOrbits, id: string) => {
    const found = model.clusters().find((cluster) => cluster.id === id);
    if (!found) throw new Error(`${id} is not on the stage`);
    return found;
  };
  const studio = (project: string) => `project:${JSON.stringify([project, "studio"])}`;
  // A distance along the crew's own plane, which tilts 42 degrees and leans -0.42 rad.
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const [dx, dy] = [a.x - b.x, a.y - b.y];
    return Math.hypot(
      dx * Math.cos(-0.42) + dy * Math.sin(-0.42),
      (dy * Math.cos(-0.42) - dx * Math.sin(-0.42)) / Math.cos((42 * Math.PI) / 180),
    );
  };
  const marks = (model: ComputerOrbits) => model.update(0, true).organizations ?? [];
  // The studio's mark is the one past the first mate's ring, in the wing.
  const studioMark = (model: ComputerOrbits) => {
    const drawn = marks(model);
    const wing = at(model, "wing:studio");
    const [mark] = drawn.sort((a, b) => apart(a, wing) - apart(b, wing));
    if (!mark) throw new Error("no organization was drawn");
    return { mark, wing };
  };
  const onStage = (ids: string[]) => {
    const model = stage(ids, null, grouping);
    model.setBox(1600, 1000);
    return model;
  };

  it("rings it apart on each computer that runs two of its projects, clear of the computer's middle", () => {
    const model = onStage(BOTH);
    expect(marks(model).map((mark) => [mark.name, mark.projectIds])).toEqual([
      ["acme", ["web", "shop"]],
      ["acme", ["web", "shop"]],
    ]);
    expect(new Set(marks(model).map((mark) => mark.id)).size).toBe(2);
    expect(model.update(0, true).suns).toHaveLength(6);
    const { mark, wing } = studioMark(model);
    for (const project of ["web", "shop"])
      expect(apart(at(model, studio(project)), mark)).toBeCloseTo(mark.ring, 3);
    expect(apart(mark, wing) - mark.reach).toBeGreaterThanOrEqual(
      CLUSTER_LAYOUT.middleClearPx - 0.001,
    );
    const docs = at(model, studio("docs"));
    expect(apart(docs, mark)).toBeGreaterThan(mark.reach + docs.radius);
    expect(wing.radius).toBeGreaterThanOrEqual(apart(mark, wing) + mark.reach - 0.001);
  });

  it("stands an organization that is alone on a computer off its picture and name", () => {
    const model = onStage(["docs-home", "web-studio", "shop-studio"]);
    const { mark, wing } = studioMark(model);
    expect(marks(model)).toHaveLength(1);
    expect(wing).toMatchObject({ centered: true, labelY: wing.y });
    // Straight above its computer, a name with no room in the ring stands on
    // the first mate's side of it: left, for the wing on the right.
    expect(mark.beside).toBe(-1);
    expect(apart(mark, wing) - mark.reach).toBeGreaterThanOrEqual(
      CLUSTER_LAYOUT.middleClearPx - 0.001,
    );
  });

  it("draws none across computers that run one of its projects each", () => {
    expect(marks(onStage(["web-home", "shop-studio", "docs-studio"]))).toEqual([]);
  });

  it("draws one only on the computer that runs both, where each runs a different pair", () => {
    const model = onStage([...HOME, "web-studio", "docs-studio"]);
    expect(marks(model).map((mark) => mark.id)).toEqual(["organization:github.com/acme"]);
  });

  it("loses only one computer's ring when that computer's second project leaves, and draws it again", () => {
    const model = onStage(BOTH);
    model.update(0);
    model.leave("shop-studio", "home", 16);
    for (let now = 32; now <= 4000; now += 16) model.update(now);
    expect(marks(model).map((mark) => mark.id)).toEqual(["organization:github.com/acme"]);
    expect(model.update(4000, true).suns).toHaveLength(5);
    model.spawn("shop-studio", "working", 4016, true, "high");
    expect(marks(model)).toHaveLength(2);
  });
});

describe("the stage with No grouping", () => {
  const none = (focus: string | null = null) => ({ ...input(focus), grouping: "none" as const });

  it("draws every in-reach crewmate on the first mate's one unnamed ring", () => {
    const model = stage(
      ["web-home", "web-studio", "shop-studio", "scratch-studio"],
      "shop",
      none("shop"),
    );
    for (const id of ["web-home", "web-studio", "shop-studio", "scratch-studio"])
      expect(clusterOf(model, id)).toBe(HOME_COMPUTER);
    expect(model.byProject).toBe(false);
    expect(model.multiple).toBe(false);
    expect(model.clusters()).toEqual([]);
  });

  it("keeps an away computer's crew in its own dimmed group beside the first mate's ring", () => {
    const model = stage(["web-home", "shop-studio", "web-away"], null, none());
    expect(clusterOf(model, "shop-studio")).toBe(HOME_COMPUTER);
    expect(clusterOf(model, "web-away")).toBe("away-mac");
    expect(model.clusters().map((c) => [c.id, c.name, c.reachable])).toEqual([
      [HOME_COMPUTER, "", true],
      ["away-mac", "Computer away-mac", false],
    ]);
  });

  it("goes back to each computer's group when By computer is picked again", () => {
    const model = stage(["web-home", "web-studio"], null, none());
    expect(clusterOf(model, "web-studio")).toBe(HOME_COMPUTER);
    model.setGrouping(null);
    expect(clusterOf(model, "web-studio")).toBe("studio");
  });
});

// INF-675's Design C, as the captain approved it: computer wings with
// project suns. The first mate's computer's projects sit on the ring round the
// first mate, each other computer's in a wing of its own named for it, a
// project on two computers has a sun on each, and built-in projects stay with
// the first mate. A computer out of reach keeps every one of those places: the
// ask was that going offline must not move or change Home's layout.
describe("the stage grouped by computer and then project", () => {
  const byComputerProject = (focus: string | null = null) => ({
    ...input(focus),
    grouping: "computer-project" as const,
  });
  const STUDIO_WEB = `project:${JSON.stringify(["website", "studio"])}`;
  const STUDIO_SHOP = `project:${JSON.stringify(["shop", "studio"])}`;
  const AWAY_WEB = `project:${JSON.stringify(["website", "away-mac"])}`;

  it("gives each project of the person's own a group on each computer, in reach or not, and seats the built-in ones with the first mate", () => {
    const crew = ["web-home", "web-studio", "shop-studio", "scratch-studio", "web-away"].map(
      crewAt,
    );
    const plan = groupPlanOf(byComputerProject(), crew);
    if (!plan) throw new Error("Expected a plan");
    const groups = Object.fromEntries(
      crew.map((cm) => [cm.id, groupOf(plan, byComputerProject(), cm)]),
    );
    expect(groups).toEqual({
      "web-home": "project:website",
      "web-studio": STUDIO_WEB,
      "shop-studio": STUDIO_SHOP,
      "scratch-studio": HOME_COMPUTER,
      "web-away": AWAY_WEB,
    });
  });

  it("keeps the focused project's crew in its own groups, since no project sits with the first mate", () => {
    const model = stage(
      ["web-home", "web-studio", "shop-home"],
      "website",
      byComputerProject("website"),
    );
    expect(clusterOf(model, "web-home")).toBe("project:website");
    expect(clusterOf(model, "web-studio")).toBe(STUDIO_WEB);
  });

  it("seats another computer's project groups in its wing, clear of the first mate's ring and inside the scene, named for that computer", () => {
    const model = stage(
      ["web-home", "shop-home", "web-studio", "shop-studio", "scratch-studio"],
      null,
      byComputerProject(),
    );
    model.setBox(1200, 576);
    const frame = model.update(0, true);
    expect(clusterOf(model, "scratch-studio")).toBe(HOME_COMPUTER);
    const byId = (a: string[], b: string[]) => String(a[0]).localeCompare(String(b[0]));
    expect(
      model
        .labeled()
        .map((c) => [c.id, c.name])
        .sort(byId),
    ).toEqual(
      [
        ["project:website", "website"],
        ["project:shop", "shop"],
        [STUDIO_WEB, "website"],
        [STUDIO_SHOP, "shop"],
        ["wing:studio", "Computer studio"],
      ].sort(byId),
    );
    const at = (id: string) => {
      const found = model.clusters().find((c) => c.id === id);
      if (!found) throw new Error(`${id} is not on the stage`);
      return found;
    };
    const wing = at("wing:studio");
    // The captain's ask on INF-678: the computer's name in the middle of its orbit.
    expect(wing).toMatchObject({ centered: true, labelY: wing.y });
    const ringReach = Math.max(
      ...["project:website", "project:shop"].map((id) => Math.abs(at(id).x) + at(id).radius),
    );
    expect(Math.abs(wing.x) - wing.radius).toBeGreaterThan(ringReach);
    expect(Math.abs(wing.x) + wing.radius).toBeLessThan(frame.scene?.halfWidth ?? 0);
    for (const id of [STUDIO_WEB, STUDIO_SHOP])
      expect(Math.hypot(at(id).x - wing.x, at(id).y - wing.y) + at(id).radius).toBeLessThanOrEqual(
        wing.radius + 1e-9,
      );
    expect(frame.computerRings).toEqual([{ x: wing.x, y: wing.y, ring: expect.any(Number) }]);
    // The captain's minimum-ring answer on INF-678's review: crew orbits stand clear of the wing's picture and name.
    const ring = frame.computerRings?.[0]?.ring ?? 0;
    for (const id of [STUDIO_WEB, STUDIO_SHOP])
      expect(ring - at(id).radius).toBeGreaterThanOrEqual(CLUSTER_LAYOUT.middleClearPx);
  });

  // The first screen's language sweep read the wings still gliding outward
  // after the stage first measured itself, so the scene's width depended on
  // the moment it read (tests/browser/languageFirstScreen.ts).
  it("seats the wings where the stage's first measure puts them on the next frame", () => {
    const people = ["web-home", "shop-home", "web-studio", "shop-studio"];
    const measuring = stage(people, null, byComputerProject());
    measuring.update(0, false);
    measuring.setBox(1200, 576);
    const next = measuring.update(16, false);
    const measured = stage(people, null, byComputerProject());
    measured.setBox(1200, 576);
    const rest = measured.update(0, true);
    const wing = (model: ComputerOrbits) => model.clusters().find((c) => c.id === "wing:studio");
    expect(wing(measuring)?.x).toBe(wing(measured)?.x);
    expect(next.scene?.halfWidth).toBe(rest.scene?.halfWidth);
  });

  // The captain's ask on INF-747: "i expect to see two computer orbits spread
  // out on both sides to make max use of the stage instead of main computer
  // center when we only have two computers, which makes it look lopsided".
  it("fills the room with the first mate's ring and the one other computer's wing, their middle at the room's middle", () => {
    const model = stage(
      ["web-home", "shop-home", "web-studio", "shop-studio"],
      null,
      byComputerProject(),
    );
    model.setBox(1200, 576);
    const frame = model.update(0, true);
    const wing = model.clusters().find((c) => c.id === "wing:studio");
    const middle = frame.scene?.middle ?? 0;
    expect(middle).toBeCloseTo((CLUSTER_LAYOUT.gapPx + 2 * (wing?.radius ?? 0)) / 2, 6);
    const reach = sceneReach(frame);
    const { scale, offset } = frameScene({
      width: 1200,
      rails: { left: 0, right: 0 },
      reach,
      heightFit: 1,
      middle,
    });
    const firstMate = 600 + offset;
    expect(firstMate + middle * scale).toBeCloseTo(600, 6);
    // The scene keeps the same room to the window's edges on both sides.
    const left = firstMate - reach.left * scale;
    const right = 1200 - (firstMate + reach.right * scale);
    expect(left).toBeGreaterThanOrEqual(-1);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    expect(firstMate + ((wing?.x ?? 0) + (wing?.radius ?? 0)) * scale).toBeLessThan(1200 - right);
  });

  // The captain's ask on INF-801: "We are somehow back to having two pages
  // again. Let's revert that. We liked our one page."
  it("seats eight projects of the first mate's computer and the other computer's wing on one page", () => {
    const names = ["website", "shop", "docs", "billing", "mobile-app", "search", "mail", "notes"];
    const model = stage(
      [...names.map((name) => `${name}-home`), "website-studio", "docs-studio"],
      null,
      {
        ...byComputerProject(),
        projects: names.map((name) => ({ id: name, name, builtIn: false })),
        projectOf: (id) => id.replace(/-(home|studio)$/, ""),
      },
    );
    model.setBox(1200, 576);
    model.update(0, true);
    expect(model.pages).toBe(1);
    expect(
      model
        .clusters()
        .map((c) => c.id)
        .sort(),
    ).toEqual(
      [
        ...names.map((name) => `project:${name}`),
        `project:${JSON.stringify(["website", "studio"])}`,
        `project:${JSON.stringify(["docs", "studio"])}`,
        "wing:studio",
        HOME_COMPUTER,
      ].sort(),
    );
  });

  it("draws a sun for a project on each computer that runs it", () => {
    const model = stage(["web-home", "web-studio", "shop-studio"], null, byComputerProject());
    const frame = model.update(0, true);
    expect(frame.suns?.map((sun) => [sun.projectId, sun.group])).toEqual([
      ["website", "project:website"],
      ["website", STUDIO_WEB],
      ["shop", STUDIO_SHOP],
    ]);
  });

  // A project's sun on each computer eases its own light, so both dim at the
  // surface move's pace when another project is lit.
  it("dims each of a project's suns on two computers at the same pace", () => {
    const model = stage(["web-home", "web-studio", "shop-home"], null, byComputerProject());
    const frame = model.update(0, true);
    const state = new Map<string, number>();
    const all = { project: null, projectOf: (id: string) => PROJECT_OF[id] };
    lightFrame(frame, all, state, 0, 200);
    const lit = lightFrame(frame, { ...all, project: "shop" }, state, 100, 200);
    const half = 1 - (1 - OUT_OF_FOCUS_LIGHT) / 2;
    expect(lit.suns?.map((sun) => [sun.group, sun.light ?? 1])).toEqual([
      ["project:website", half],
      [STUDIO_WEB, half],
      ["project:shop", 1],
    ]);
  });

  it("keeps an away computer's crew frozen in its project's group in its wing, named for it and out of reach", () => {
    const model = stage(["web-home", "web-studio", "web-away"], null, byComputerProject());
    const frame = model.update(0, true);
    expect(clusterOf(model, "web-away")).toBe(AWAY_WEB);
    expect(model.labeled().find((c) => c.id === "wing:away-mac")).toMatchObject({
      name: "Computer away-mac",
      reachable: false,
    });
    expect(frame.crew.find((c) => c.id === "web-away")).toMatchObject({ activityUnknown: true });
  });

  // The captain's ask on INF-678 puts the computer's picture in its wing's
  // middle for the crew to orbit; a computer leaving reach once drew its
  // frozen crew where the group last stood by computer, far from its wing.
  it("freezes a computer's crew round its wing's middle when it leaves reach", () => {
    const model = stage(["web-home", "web-studio", "shop-studio"], null, byComputerProject());
    for (let t = 16; t < 2000; t += 16) model.update(t, false);
    model.configure([device("studio", { inReach: false }), device("away-mac", { inReach: false })]);
    let frame = model.update(2000, false);
    for (let t = 2016; t < 4000; t += 16) frame = model.update(t, false);
    const wing = model.labeled().find((c) => c.id === "wing:studio");
    expect(wing).toMatchObject({ reachable: false, centered: true });
    for (const [id, group] of [
      ["web-studio", STUDIO_WEB],
      ["shop-studio", STUDIO_SHOP],
    ] as const) {
      const crewmate = frame.crew.find((c) => c.id === id);
      expect(crewmate?.computerId).toBe(group);
      const apart = Math.hypot(
        (crewmate?.x ?? 0) - (wing?.x ?? 0),
        (crewmate?.y ?? 0) - (wing?.y ?? 0),
      );
      expect(apart, id).toBeLessThanOrEqual(wing?.radius ?? 0);
    }
  });

  describe("with a computer going out of reach and coming back", () => {
    const acme = { id: "github.com/acme-labs", name: "acme-labs" };
    const BOARD: GroupProject[] = [
      { id: "scratch", name: "Scratch", builtIn: true },
      { id: "website", name: "website", builtIn: false },
      { id: "shop", name: "shop", builtIn: false },
      { id: "billing", name: "billing", builtIn: false, organization: acme },
      { id: "support", name: "support", builtIn: false, organization: acme },
    ];
    // Each crewmate, its computer and its project; the last one's start has not named its project yet.
    const ROSTER: Array<[id: string, computer: string, project: string | undefined]> = [
      ["web-1", HOME_COMPUTER, "website"],
      ["web-2", HOME_COMPUTER, "website"],
      ["shop-1", HOME_COMPUTER, "shop"],
      ["billing-1", HOME_COMPUTER, "billing"],
      ["support-1", HOME_COMPUTER, "support"],
      ["web-3", "studio", "website"],
      ["billing-2", "studio", "billing"],
      ["billing-3", "studio", "billing"],
      ["support-2", "studio", "support"],
      ["scratch-1", "studio", "scratch"],
      ["starting-1", "studio", undefined],
    ];
    const started = (patch: Partial<DeviceView>) => {
      const model = new ComputerOrbits(0);
      model.configure([device("studio", patch)]);
      for (const [id, computer] of ROSTER) {
        model.setPlacement(id, computer === HOME_COMPUTER ? null : computer);
        model.spawn(id, "working", 0, true, "high");
      }
      model.settleBootRoster(0);
      model.setGrouping({
        grouping: "computer-project",
        projects: BOARD,
        projectOf: (id) => ROSTER.find(([each]) => each === id)?.[2],
        focus: null,
      });
      model.setBox(1200, 576);
      return model;
    };
    /** Everything the stage draws that has a place or a size, and nothing that says how a computer is. */
    const layout = (model: ComputerOrbits, now: number) => {
      const frame = model.update(now, true);
      return {
        clusters: model
          .clusters()
          .map(({ id, x, y, labelY, radius }) => ({ id, x, y, labelY, radius })),
        crew: frame.crew
          .map(({ id, computerId, x, y, size }) => ({ id, computerId, x, y, size }))
          .sort((a, b) => a.id.localeCompare(b.id)),
        orbits: frame.orbits,
        suns: frame.suns,
        organizations: frame.organizations,
        computerRings: frame.computerRings,
        projectPath: frame.projectPath,
        scene: frame.scene,
        pages: model.pages,
      };
    };
    const inReach = (model: ComputerOrbits) =>
      model.clusters().find((cluster) => cluster.id === "wing:studio")?.reachable;

    it.each<[string, Partial<DeviceView>]>([
      ["out of reach", {}],
      ["updating", { updating: true }],
      ["connecting", { ssh: { state: "connecting" } }],
    ])("moves, resizes and regroups nothing while it is %s, or once it is back", (_, why) => {
      const model = started({});
      const online = layout(model, 0);
      expect(online.crew.map((c) => c.id)).toEqual(ROSTER.map(([id]) => id).sort());
      expect(online.organizations?.map((mark) => mark.name)).toEqual(["acme-labs", "acme-labs"]);
      model.configure([device("studio", { inReach: false, ...why })]);
      expect(layout(model, 0)).toEqual(online);
      expect(inReach(model)).toBe(false);
      model.configure([device("studio")]);
      expect(layout(model, 0)).toEqual(online);
      expect(inReach(model)).toBe(true);
    });

    it("seats everyone the same when the app starts with it out of reach", () => {
      expect(layout(started({ inReach: false }), 0)).toEqual(layout(started({}), 0));
    });

    // The stage measures its room after a frame, and reduced motion paints none
    // of its own: a room taken only with the next change would move every ring
    // when that change is a computer going out of reach.
    it("moves nothing on a still stage whose room was measured before it went out of reach", () => {
      const model = started({});
      let frame = model.update(0, true);
      model.subscribe(() => {
        frame = model.update(0, true);
      });
      const places = () => ({
        crew: Object.fromEntries(frame.crew.map(({ id, x, y }) => [id, { x, y }])),
        suns: frame.suns,
        rings: frame.computerRings,
      });
      model.setBox(1600, 800);
      const online = places();
      expect(online.suns).not.toHaveLength(0);
      model.configure([device("studio", { inReach: false })]);
      expect(places()).toEqual(online);
    });

    // A built-in project's crewmate sits with the first mate wherever it runs,
    // so its own computer's reach, not its ring's, says what is known of it.
    it("shows what is last known of its crewmate on the first mate's ring, and the others there live", () => {
      const drawn = (patch: Partial<DeviceView>) => {
        const { crew } = started(patch).update(0, true);
        const of = (id: string) => crew.find((c) => c.id === id);
        return { scratch: of("scratch-1"), home: of("web-1") };
      };
      const online = drawn({});
      const offline = drawn({ inReach: false });
      expect(online.scratch).toMatchObject({ computerId: HOME_COMPUTER, status: "working" });
      expect(online.scratch?.activityUnknown).toBeUndefined();
      expect(offline.scratch).toMatchObject({
        computerId: HOME_COMPUTER,
        activityUnknown: true,
        work: 0,
      });
      expect(offline.scratch?.alpha).toBeLessThan(online.scratch?.alpha ?? 0);
      expect(offline.home).toEqual(online.home);
    });

    it("takes its wing off the stage once it is removed and its crew have left", () => {
      const model = started({ inReach: false });
      expect(layout(model, 0).clusters.map((cluster) => cluster.id)).toContain("wing:studio");
      model.configure([]);
      for (const [id, computer] of ROSTER) if (computer === "studio") model.leave(id, "away", 0);
      for (let now = 16; now <= 3000; now += 16) model.update(now, false);
      const left = layout(model, 3016);
      expect(left.clusters.filter((cluster) => cluster.id.includes("studio"))).toEqual([]);
      expect(left.crew.map((c) => c.id)).toEqual(
        ROSTER.flatMap(([id, computer]) => (computer === HOME_COMPUTER ? [id] : [])).sort(),
      );
    });
  });

  it("goes back to each computer's group when By computer is picked again", () => {
    const model = stage(["web-home", "web-studio", "shop-studio"], null, byComputerProject());
    expect(model.update(0, true).computerRings).toHaveLength(1);
    model.setGrouping(null);
    expect(clusterOf(model, "web-home")).toBe(HOME_COMPUTER);
    expect(clusterOf(model, "web-studio")).toBe("studio");
    expect(clusterOf(model, "shop-studio")).toBe("studio");
    expect(model.update(0, true).computerRings).toEqual([]);
  });

  // Review of INF-678's build: the captain asked to drop the This computer
  // name only, so a window on another computer keeps naming the first mate's
  // computer. It stands under the first mate, as another computer's name
  // stands under its picture (the captain: "name goes to below center icon,
  // like zm4 is"), never under the ring, where the message box covered it.
  it("names the first mate's computer under the first mate in a window on another computer, and not as This computer", () => {
    const names = (model: ComputerOrbits) => {
      model.update(0, true);
      return model.labeled().map((c) => c.name);
    };
    const home = (model: ComputerOrbits) => {
      const cluster = model.labeled().find((c) => c.id === HOME_COMPUTER);
      return cluster && { x: cluster.x, labelY: cluster.labelY, centered: cluster.centered };
    };
    const underFirstMate = { x: 0, labelY: CLUSTER_LAYOUT.homeNamePx, centered: undefined };
    const here = stage(["web-home", "web-studio"], null, byComputerProject());
    expect(names(here)).not.toContain("This computer");
    const view = stage(["web-home", "web-studio"], null, byComputerProject());
    view.configure([device("studio"), device("away-mac", { inReach: false })], "Office Mac");
    expect(names(view)).toContain("Office Mac");
    expect(home(view), "By computer and project").toEqual(underFirstMate);
    view.setGrouping(null);
    expect(names(view)).toEqual(["Office Mac", "Computer studio"]);
    expect(home(view), "By computer").toEqual(underFirstMate);
  });

  // Review of INF-678's build: a page holds five seats on the ring and five
  // wings By computer and project, but five seats in all By project, so
  // switching between them with the same crew pages anew.
  it("pages anew when By computer and project follows By project with the same crew", () => {
    const own = ["a", "b", "c", "d", "e", "f"];
    const projects: GroupProject[] = [
      ...own.map((id) => ({ id, name: id, builtIn: false })),
      { id: "website", name: "website", builtIn: false },
    ];
    const projectOf = (id: string) => (id === "web-away" ? "website" : id.replace("-home", ""));
    const byProject = { grouping: "project" as const, projects, projectOf, focus: null };
    const model = stage([...own.map((id) => `${id}-home`), "web-away"], null, byProject);
    const onPage = () => {
      model.update(0, true);
      return model.clusters().map((c) => c.id);
    };
    expect(onPage()).not.toContain("away-mac");
    model.setGrouping({ ...byProject, grouping: "computer-project" });
    expect(onPage()).toContain("wing:away-mac");
  });
});

// Formal verification of the captain's rule on INF-14053, "no grouping
// (everything grouped under the default first mate cluster)", with their
// answer A for away computers: under No grouping, every crewmate whose
// computer is in reach sits on the first mate's ring and every crewmate of an
// away computer sits in that computer's group, whatever the roster, projects,
// focus or computers. Each case runs on the real stage; the expected group is
// read from the case's own devices, never from the rule under test.
describe("No grouping's rule over generated rosters", () => {
  const SEED = 14053;
  const CASES = 400;
  const COMPUTERS = [HOME_COMPUTER, "studio", "lab", "attic", "gone"];

  it(`seats each crewmate as the rule says in ${CASES} generated cases (seed ${SEED})`, () => {
    const next = seededRandom(SEED);
    for (let n = 0; n < CASES; n += 1) {
      // Each case varies which computers are paired and in reach, whether one
      // was removed, how many crew there are and where each runs, the board's
      // projects (built in, the person's own, or unnamed) and the focus.
      const paired = ["studio", "lab", "attic"].filter(() => next() < 0.8);
      const devices = paired.map((id) => device(id, { inReach: next() < 0.6 }));
      const reach = new Map(devices.map((d) => [d.id, d.inReach === true]));
      const projects = PROJECTS.filter(() => next() < 0.7);
      const size = Math.floor(next() * 9);
      const roster = Array.from({ length: size }, (_, i) => ({
        id: `crew-${n}-${i}`,
        computer: pickFrom(next, COMPUTERS),
        project: pickFrom(next, [...PROJECTS.map((p) => p.id), "unnamed"]),
      }));
      const focus = next() < 0.5 ? null : pickFrom(next, PROJECTS).id;
      const grouping: CrewGroupingInput = {
        grouping: "none",
        projects,
        projectOf: (id) => roster.find((cm) => cm.id === id)?.project,
        focus,
      };
      const model = new ComputerOrbits(0);
      model.configure(devices);
      for (const cm of roster) {
        model.setPlacement(cm.id, cm.computer === HOME_COMPUTER ? null : cm.computer);
        model.spawn(cm.id, "working", 0, true, "high");
      }
      model.settleBootRoster(0);
      model.setGrouping(grouping);
      const frame = model.update(0, true);
      for (const cm of roster) {
        const inReach = cm.computer === HOME_COMPUTER || reach.get(cm.computer) === true;
        const expected = inReach ? HOME_COMPUTER : cm.computer;
        const context = { case: n, crewmate: cm, devices, projects, focus };
        expect({ ...context, group: model.groupOf(cm.id) }).toEqual({
          ...context,
          group: expected,
        });
        expect({ ...context, drawn: drawnIn(frame, cm.id) }).toEqual({
          ...context,
          drawn: expected,
        });
      }
      expect(model.byProject).toBe(false);
    }
  });
});
