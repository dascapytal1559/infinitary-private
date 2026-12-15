import type { DeviceView } from "@shared/devices";
import type { FmEvent } from "@shared/events";
import { describe, expect, it } from "vitest";
import { CLUSTER_LAYOUT, ComputerOrbits, HOME_COMPUTER, PROJECTS_PER_PAGE } from "./computers";
import {
  builtInProject,
  type CrewGroupingInput,
  type GroupProject,
  groupOf,
  groupPlanOf,
} from "./crewGroups";
import { applyCrewEvent } from "./crewSignal";
import { lightFrame, OUT_OF_FOCUS_LIGHT, restedLight } from "./focusLight";
import { formationRadius } from "./orbitalPlanes";

// Grouping the crew animation by project (docs/crew-orbits.md, "Grouping by
// project"), as the captain approved it on INF-6955: the middle ring holds the
// only project of their own with crew, else the focused one; "the default
// built-in projects should always stay with first mate"; an away computer's
// crew keep its frozen group.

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
    expect(plan).toEqual({ middle: "website", groups: [] });
    expect(new Set(Object.values(groups))).toEqual(new Set([HOME_COMPUTER]));
  });

  it("gives each of two projects a group in the board's order, with nothing focused", () => {
    const { plan, groups } = groupsOf(null, ["shop-home", "web-studio", "scratch-studio"]);
    expect(plan).toEqual({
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
const clusterOf = (model: ComputerOrbits, id: string) =>
  model.update(0, true).crew.find((c) => c.id === id)?.computerId;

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

  // The captain's ask: "allow more projects in a single page". A page held
  // five project groups; it now holds eight, and the ninth pages on.
  it("shows eight project groups on a page and pages the ninth, drawing every crewmate", () => {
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
      return { groups: model.clusters().map((c) => c.id), crew };
    };
    expect(model.pages).toBe(2);
    expect(onPage(0).groups).toEqual([
      HOME_COMPUTER,
      "project:website",
      "project:shop",
      "project:docs",
      "project:mobile-app",
      "project:billing",
      "project:analytics",
      "project:design-system",
      "project:search",
    ]);
    expect(onPage(1).groups).toEqual([HOME_COMPUTER, "project:mail"]);
    const drawn = new Set([...onPage(0).crew, ...onPage(1).crew]);
    expect([...drawn].sort()).toEqual(names.map((name) => `${name}-home`).sort());
  });

  // The captain: "Long eliptical instead of rectangle. Shape follows div box
  // shape". Eight groups sit on an ellipse whose width over height is the box's.
  it("seats eight project groups on an ellipse that takes the box's shape, clear of each other", () => {
    const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
    let lastModel: ComputerOrbits | undefined;
    const seats = (width: number, height: number) => {
      const model = stage(
        names.map((name) => `${name}-home`),
        null,
        {
          ...input(),
          projects: names.map((name) => ({ id: name, name, builtIn: false })),
          projectOf: (id) => id.replace(/-home$/, ""),
        },
      );
      model.setBox(width, height);
      model.update(0, true);
      lastModel = model;
      return model.clusters().filter((c) => c.id !== HOME_COMPUTER);
    };
    const spread = (list: Array<{ x: number; y: number; radius: number }>) => ({
      x: Math.max(...list.map((c) => Math.abs(c.x))),
      y: Math.max(...list.map((c) => Math.abs(c.y))),
    });
    const wide = seats(1600, 640);
    const wideModel = lastModel as ComputerOrbits;
    const tall = seats(640, 1600);
    expect(wide).toHaveLength(8);
    // The drawn line (the captain: "Draw the line where projects should be
    // scattered around the central tesseract") is the ellipse every seat is on.
    const path = wideModel.update(0, true).projectPath;
    expect(path?.a).toBeCloseTo((path?.b ?? 0) * 2.5, 1);
    for (const c of wide)
      expect((c.x / (path?.a ?? 1)) ** 2 + (c.y / (path?.b ?? 1)) ** 2).toBeCloseTo(1, 1);
    // The ellipse's long axis lies along the box's long side: 4:1 and 1:4 boxes
    // hit the aspect clamp's 4, so the seats' reach keeps that ratio.
    expect(spread(wide).x / spread(wide).y).toBeGreaterThan(2);
    expect(spread(tall).y / spread(tall).x).toBeGreaterThan(1.5);
    // No two groups overlap, and none touches the first mate's formation.
    for (const list of [wide, tall]) {
      for (const [i, c] of list.entries()) {
        expect(Math.hypot(c.x, c.y)).toBeGreaterThan(c.radius + 150);
        for (const other of list.slice(i + 1)) {
          expect(Math.hypot(c.x - other.x, c.y - other.y)).toBeGreaterThanOrEqual(
            c.radius + other.radius,
          );
        }
      }
    }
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
    // Within each side, crew remain ordered far to near.
    const otherDepths = frame.crew.slice(0, firstHomeCrew).map((c) => c.depth);
    const homeDepths = frame.crew.slice(firstHomeCrew).map((c) => c.depth);
    expect(otherDepths).toEqual([...otherDepths].sort((a, b) => a - b));
    expect(homeDepths).toEqual([...homeDepths].sort((a, b) => a - b));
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
  function settle(model: ComputerOrbits, from: number): number {
    for (let now = from; now <= from + 4000; now += 16) model.update(now);
    return from + 4016;
  }
  const seats = (model: ComputerOrbits) =>
    Object.fromEntries(
      model
        .clusters()
        .filter((cluster) => cluster.id !== HOME_COMPUTER)
        .map((cluster) => [cluster.id.slice("project:".length), { x: cluster.x, y: cluster.y }]),
    );
  // Settled springs still close the last fraction of a pixel.
  const expectAt = (seat: { x: number; y: number } | undefined, at: { x: number; y: number }) => {
    expect(seat?.x).toBeCloseTo(at.x, 1);
    expect(seat?.y).toBeCloseTo(at.y, 1);
  };
  // Every group here holds one crewmate, so a wing's clusters stand one step apart.
  const halfStep =
    (2 * formationRadius(1) * CLUSTER_LAYOUT.sizeShare +
      CLUSTER_LAYOUT.gapPx +
      CLUSTER_LAYOUT.stackPx) /
    2;

  // INF-161's rule, on the ellipse: a group keeps its side and its slot when
  // another project joins or leaves, so none crosses the first mate.
  it("keeps every group in its slot on the ellipse when another joins or leaves", () => {
    const model = crewed(["website", "shop", "studio", "billing"]);
    let now = settle(model, 16);
    const before = seats(model);
    expect(Object.keys(before).sort()).toEqual(["billing", "shop", "studio", "website"]);

    start(model, "docs", now);
    now = settle(model, now);
    const joined = seats(model);
    const quadrant = (p?: { x: number; y: number }) => [Math.sign(p?.x ?? 0), Math.sign(p?.y ?? 0)];
    for (const id of ["website", "shop", "studio", "billing"])
      expect(quadrant(joined[id])).toEqual(quadrant(before[id]));
    expect(Object.keys(joined)).toContain("docs");

    model.leave("shop-1", "home", now);
    settle(model, now);
    const left = seats(model);
    expect(left.shop).toBeUndefined();
    for (const id of ["website", "studio", "billing", "docs"])
      expect(quadrant(left[id])).toEqual(quadrant(joined[id]));
  });

  it("seats a project joining a full page on the next page, leaving the full one as it was", () => {
    const full = ADDED.filter((id) => id !== "docs").slice(0, PROJECTS_PER_PAGE - 1);
    const model = crewed(full);
    let now = settle(model, 16);
    const before = seats(model);
    expect(Object.keys(before)).toHaveLength(PROJECTS_PER_PAGE - 1);
    expect(model.pages).toBe(1);

    start(model, "docs", now);
    now = settle(model, now);
    expect(model.pages).toBe(2);
    expect(seats(model)).toEqual(before);
    model.setPage(1);
    settle(model, now);
    expect(Object.keys(seats(model))).toEqual(["docs"]);
  });

  // FORK.md's "Project groups hold their wings": a group keeps its side,
  // which the goodnight review of INF-161's change found lost on Next
  // projects and Previous projects. Docs leaving lets analytics, from the
  // second page, take its seat on the first.
  it("brings every group back to its seat after Next projects and Previous projects", () => {
    const model = crewed(ADDED);
    let now = settle(model, 16);
    model.leave("docs-1", "home", now);
    now = settle(model, now);
    const before = seats(model);
    expect(Object.keys(before)).toContain("analytics");
    expect(model.pages).toBe(2);

    model.setPage(1);
    now = settle(model, now);
    model.setPage(0);
    settle(model, now);
    const back = seats(model);
    expect(Object.keys(back).sort()).toEqual(Object.keys(before).sort());
    for (const [id, seat] of Object.entries(before)) expectAt(back[id], seat);
  });

  // Analytics sat in the second page's first slot; coming to the first page
  // it finds that slot held, so it takes the one docs left.
  it("keeps every group that stayed in its seat when one leaves while the next page shows", () => {
    const model = crewed(ADDED);
    let now = settle(model, 16);
    const { docs, ...stayed } = seats(model);
    if (!docs) throw new Error("docs had no seat on the first page");
    model.setPage(1);
    now = settle(model, now);
    expect(Object.keys(seats(model))).toEqual(["analytics", "calendar", "photos"]);

    model.leave("docs-1", "home", now);
    now = settle(model, now);
    model.setPage(0);
    settle(model, now);
    const back = seats(model);
    expect(Object.keys(back).sort()).toEqual([...Object.keys(stayed), "analytics"].sort());
    for (const [id, seat] of Object.entries(stayed)) expectAt(back[id], seat);
    expectAt(back.analytics, docs);
  });
});
