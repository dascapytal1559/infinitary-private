import type { CenterCue, CrewedWait } from "@shared/dependencyVisual";
import { type DeviceView, deviceConnecting, deviceRunsWork } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import type { Slot } from "@shared/modelSlots";
import { HERE } from "../../../../shared/deviceNames";
import { Spring } from "../face";
import type { MeteorFrame } from "../meteors";
import type { SupernovaFrame } from "../supernova";
import type { WarpFrame } from "../warp";
import { type Program, programShare } from "./constellation";
import {
  type CrewGroupingInput,
  type GroupPlan,
  groupOf,
  groupPlanOf,
  HOME_GROUP,
  PROJECT_GROUP,
} from "./crewGroups";
import {
  CrewOrbit,
  type CrewStatus,
  type CrewWait,
  type Cue,
  type DependencyLink,
  type LeaveMode,
  type OrbitFrame,
  type PacketDirection,
} from "./orbit";
import { formationRadius } from "./orbitalPlanes";
import type { ProjectSun } from "./orbitFrame";

export const HOME_COMPUTER = HOME_GROUP;
export const COMPUTERS_PER_PAGE = 6;
/**
 * Grouped by project, a page holds the first mate's ring and eight project
 * groups, four a wing, where by computer it holds five others (the captain:
 * "allow more projects in a single page").
 */
export const PROJECTS_PER_PAGE = 9;

/**
 * Where project groups sit on the ellipse around the first mate, degrees of
 * its parametric angle (0 is right, 90 is down), in the order groups arrive:
 * the first two keep the wings' left and right, and each slot is fixed so a
 * group joining takes a free seat instead of moving the others to even
 * spacing.
 */
const ELLIPSE_SLOTS = [0, 180, 45, 225, 135, 315, 90, 270] as const;
/** The box's width over its height before the stage has measured it. */
const DEFAULT_BOX_ASPECT = 1.6;

/**
 * The multi-computer stage the captain chose on the FI3-1519 plan: every
 * other computer's crew form the home formation at a share of its size, in
 * two wings left and right of the home formation beyond its edge plus a
 * gap, stacked within a wing; the whole scene shrinks only when the room
 * the open side panels leave is narrower than it, or the window shorter
 * (docs/crew-orbits.md, "Multiple work computers" and "The room the panels
 * leave").
 */
export const CLUSTER_LAYOUT = {
  /** Clear air between the home formation's edge and a cluster's, px. */
  gapPx: 40,
  /** A remote cluster's orbits, as a share of home's. */
  sizeShare: 0.5,
  /** A cluster crewmate's glyph, px, before the depth cue... */
  crewGlyphPx: 23,
  /** ...and once the cluster holds more crew than `crowdedCrew`. */
  crowdedGlyphPx: 18,
  crowdedCrew: 12,
  /** Half a glyph beyond the outer orbit: where a formation's edge is, px. */
  glyphPx: 13,
  /** A cluster's name sits this far under its edge, px. */
  labelPx: 20,
  /** Room for that name between stacked clusters, on top of the gap, px. */
  stackPx: 22,
  /** Clear air the scene keeps from the room's sides, px... */
  sideMarginPx: 24,
  /** ...and from the top bar and the input, px. */
  endMarginPx: 44,
  /** Room the page controls take under a grouped-by-project ellipse, px. */
  pagerPx: 40,
  /** The scene never shrinks below this share of its size. */
  minFit: 0.3,
} as const;

/**
 * One group of crew on the stage: a computer's, or while grouping by project
 * a project's (./crewGroups.ts), whose id starts `project:`.
 */
export type ComputerCluster = {
  id: string;
  name: string;
  reachable: boolean;
  /**
   * Why a computer not in reach is away, when the device list says: its
   * update is being followed, or its connection is being made. Absent, it is
   * out of reach (`awayWord`, docs/devices.md "Updating").
   */
  away?: "updating" | "connecting";
  /** The cluster's center, px from the Firstmate's center, screen axes. */
  x: number;
  y: number;
  labelY: number;
  /** The cluster's outer orbit as painted, px. */
  radius: number;
};
/** Where a cluster is headed, its springs that carry it there, and its wing: 1 right, -1 left. */
type Seat = { x: Spring; y: Spring; radius: number; side: Side };
type Side = 1 | -1;
type Target = { x: number; y: number; radius: number; side: Side };
type LocalOrbit = {
  model: CrewOrbit;
  time: number;
  last: number;
  frozen?: OrbitFrame;
  frozenCenter?: { x: number; y: number };
  lastCenter?: { x: number; y: number };
  lastFrame?: OrbitFrame;
};

/** The original orbit always owns home. Remote computers add independent
 * adaptive orbits without changing home's geometry or lifecycle. */
export class ComputerOrbits extends CrewOrbit {
  private devices: readonly DeviceView[] = [];
  private placement = new Map<string, string | null>();
  /** Each task's project as its own change says, ahead of the board (`setProject`). */
  private projectIds = new Map<string, string>();
  private locals = new Map<string, LocalOrbit>();
  private seats = new Map<string, Seat>();
  /** While grouping by project, the groups in the order they joined the stage (`steady`). */
  private arrival: string[] = [];
  private clock: number;
  private pageIndex = 0;
  private positions = new Map<string, ComputerCluster>();
  private homeName: string = HERE.This;
  private clusterCues: Cue[] = [];
  private owners = new Map<string, string>();
  /** The crew the board has named a project for while grouping by project (`groupOf`). */
  private named = new Set<string>();
  private tiers = new Map<string, Slot | undefined>();
  private reviewEdges = new Map<string, string>();
  private waits: readonly CrewedWait[] = [];
  /** The board's programs, and the computers each is drawn on. */
  private programList: readonly Program[] = [];
  private programAt = new Map<string, readonly string[]>();
  /** Grouping by project or not at all, when Appearance asks for it (./crewGroups.ts); null groups by computer. */
  private grouping: CrewGroupingInput | null = null;
  /** The board's own reading, which alone says a closing crewmate's row has gone (`groupOf`). */
  private boardProjectOf: CrewGroupingInput["projectOf"] = () => undefined;
  private plan: GroupPlan | null = null;
  /** The crew box's width over its height: the shape the project groups' ellipse takes (`setBox`). */
  private boxAspect = DEFAULT_BOX_ASPECT;
  /** Grouped by computer, each cluster's wing, kept while it has crew (`targets`). */
  private wings = new Map<string, Side>();
  /** Each group's slot on the ellipse, kept while it stays on the stage (`ellipseSeats`). */
  private slots = new Map<string, number>();
  /** The ellipse the groups' seats were last aimed at, drawn as a line (`ellipseSeats`). */
  private pathTarget: { a: number; b: number } | null = null;
  private rosterKey = "";
  constructor(now: number, random: () => number = Math.random) {
    super(now, undefined, random, "adaptive");
    this.clock = now;
  }
  get multiple(): boolean {
    return this.computers().length > 1 && this.present().every((id) => this.placement.has(id));
  }
  /** Whether the crew sit by project now: chosen, and the board names its projects. */
  get byProject(): boolean {
    return this.plan !== null && !this.plan.none;
  }
  /**
   * Group the crew by project or not at all, or by computer with null. Each
   * crewmate whose group changes moves at once, as a late placement does
   * (`relocate`).
   */
  setGrouping(grouping: CrewGroupingInput | null): void {
    this.boardProjectOf = grouping?.projectOf ?? (() => undefined);
    // A task's change is committed before the board that names its project is
    // pushed, so its word on the project is the newer one.
    this.grouping = grouping && {
      ...grouping,
      projectOf: (id) => this.projectIds.get(id) ?? grouping.projectOf(id),
    };
    this.regroup();
  }
  /**
   * A task's project, from its own change: a starting crewmate takes its
   * project's group from its first frame instead of its computer's until the
   * board arrives.
   */
  setProject(id: string, projectId: string): void {
    if (this.projectIds.get(id) === projectId) return;
    this.projectIds.set(id, projectId);
    if (this.grouping && this.present().includes(id)) this.regroup();
  }
  /**
   * The crew box's size, px, as the stage has room for it. While grouping by
   * project the groups sit on an ellipse of the same shape, so a wide box
   * gets a long ellipse and a narrow one a tall one (the captain: "Long
   * eliptical instead of rectangle. Shape follows div box shape").
   */
  setBox(width: number, height: number): void {
    if (!(width > 0) || !(height > 0)) return;
    // Quantized so a panel gliding open does not restart every seat's spring each frame.
    this.boxAspect = Math.max(0.5, Math.min(4, Math.round((width / height) * 20) / 20));
  }
  get page(): number {
    return this.pageIndex;
  }
  /** The groups a page holds, the first mate's ring among them. */
  private get perPage(): number {
    return this.plan ? PROJECTS_PER_PAGE : COMPUTERS_PER_PAGE;
  }
  get pages(): number {
    return Math.max(1, Math.ceil((this.computers().length - 1) / (this.perPage - 1)));
  }
  setPage(page: number): void {
    const next = Math.max(0, Math.min(this.pages - 1, page));
    if (next === this.pageIndex) return;
    this.pageIndex = next;
    this.bump();
  }
  configure(devices: readonly DeviceView[], homeName: string = HERE.This): void {
    this.homeName = homeName;
    this.devices = devices;
    this.regroup();
  }
  setPlacement(id: string, deviceId: string | null): void {
    if (this.placement.get(id) === deviceId) return;
    const before = this.groupOf(id);
    this.placement.set(id, deviceId);
    this.plan = this.planFor(this.present());
    for (const each of this.present()) this.relocate(each);
    const after = this.groupOf(id);
    this.routeDependencies();
    if (before !== after) this.routePrograms(this.clock);
    this.bump();
  }
  isHome(id: string): boolean {
    return this.groupOf(id) === HOME_COMPUTER;
  }
  override present(): string[] {
    return [
      ...super.present(),
      ...Array.from(this.locals.values()).flatMap((local) => local.model.present()),
    ];
  }
  override has(id: string): boolean {
    return super.has(id) || Array.from(this.locals.values()).some((local) => local.model.has(id));
  }
  override statusOf(id: string): CrewStatus | undefined {
    return this.isHome(id)
      ? super.statusOf(id)
      : this.locals.get(this.groupOf(id))?.model.statusOf(id);
  }
  /**
   * A crewmate's placement arrived after its spawn, or changed: it leaves
   * the orbit it was on at once - no departure, no snap of the others - and
   * takes its place on the right one, still as a spark if it was one.
   */
  private relocate(id: string): void {
    const after = this.groupOf(id);
    const before = this.owners.get(id);
    if (before === after) return;
    const source = before === HOME_COMPUTER ? this : this.locals.get(before ?? "")?.model;
    const status = before === HOME_COMPUTER ? super.statusOf(id) : source?.statusOf(id);
    const wait = source?.waitOf(id) ?? null;
    const settled = source?.phaseOf(id) !== "spawning";
    if (before === HOME_COMPUTER) super.discard(id);
    else if (before) {
      const old = this.locals.get(before);
      old?.model.discard(id);
      if (old) {
        delete old.frozen;
        delete old.lastFrame;
      }
    }
    this.owners.set(id, after);
    if (after === HOME_COMPUTER)
      super.spawn(id, status ?? "idle", this.clock, settled, this.tiers.get(id), wait);
    else {
      const next = this.local(after);
      delete next.frozen;
      delete next.lastFrame;
      next.model.spawn(id, status ?? "idle", next.time, settled, this.tiers.get(id), wait);
    }
  }

  /** The computer a crewmate is placed on: home unless placed on another Mac. */
  computerOf(id: string): string {
    const placed = this.placement.get(id);
    if (!placed || this.devices.some((d) => d.id === placed && d.onThisMac)) return HOME_COMPUTER;
    return placed;
  }
  /**
   * The group a crewmate sits in: its computer's, while grouping by project
   * its project's, or with no grouping the first mate's ring, unless its
   * computer is away (./crewGroups.ts).
   * Every seat, route and name reads this; reach reads `computerOf`.
   */
  groupOf(id: string): string {
    if (!this.plan || !this.grouping) return this.computerOf(id);
    const crew = this.groupCrew(id);
    if (this.plan.none) return groupOf(this.plan, this.grouping, crew);
    // A closing task's board row goes before its fall home starts, so a
    // crewmate the board named once and stops naming keeps the group it sits
    // in, the first mate's ring included, and falls home from there instead of
    // jumping to its computer's group. One never named yet takes its
    // computer's group until its row arrives.
    const owner = this.owners.get(id);
    if (this.grouping.projectOf(id) !== undefined) this.named.add(id);
    if (
      this.boardProjectOf(id) === undefined &&
      !crew.away &&
      owner !== undefined &&
      this.named.has(id)
    )
      return owner;
    return groupOf(this.plan, this.grouping, crew);
  }
  /** Whether a computer is away: out of reach, updating, connecting or removed. */
  private away(computer: string): boolean {
    if (computer === HOME_COMPUTER) return false;
    return this.devices.find((d) => d.id === computer)?.inReach !== true;
  }
  private groupCrew(id: string): { id: string; computer: string; away: boolean } {
    const computer = this.computerOf(id);
    return { id, computer, away: this.away(computer) };
  }
  private planFor(ids: readonly string[]): GroupPlan | null {
    return groupPlanOf(
      this.grouping,
      ids.map((id) => this.groupCrew(id)),
    );
  }
  /**
   * Settles the plan for the roster as it stands and moves each crewmate
   * whose group changed: a new project's crew, the middle project's change,
   * a computer leaving or regaining reach.
   */
  private regroup(): void {
    const ids = this.present();
    this.rosterKey = ids.join();
    this.plan = this.planFor(ids);
    for (const id of ids) this.relocate(id);
    this.routeDependencies();
    this.routePrograms(this.clock);
    this.pageIndex = Math.min(this.pageIndex, this.pages - 1);
    this.bump();
  }
  /** The groups on the stage, the first mate's first: by computer, or by project (`groupOf`). */
  private computers(): Array<Pick<ComputerCluster, "id" | "name" | "reachable" | "away">> {
    if (this.plan) {
      // A computer keeps its group while it holds crew: away ones, and ones
      // whose project the board does not name yet.
      const held = this.machines().filter((computer) =>
        this.present().some((id) => this.groupOf(id) === computer.id),
      );
      // A project group whose last crewmate is leaving stays listed, so its
      // orbit keeps stepping until the fall home's cue reaches the first mate.
      const listed = new Set(this.plan.groups.map((group) => group.id));
      for (const [id, group] of this.owners)
        if (group.startsWith(PROJECT_GROUP) && this.locals.get(group)?.model.has(id))
          listed.add(group);
      const groups = (this.grouping?.projects ?? [])
        .filter((project) => listed.has(PROJECT_GROUP + project.id))
        .map((project) => ({ id: PROJECT_GROUP + project.id, name: project.name }));
      // The first mate's ring holds crew from every computer now, so it takes
      // the name of the middle project sitting there, or none (the captain's
      // answer on the review of INF-6955's build); with no grouping it has no
      // middle project, so no name.
      const projectOf = this.grouping?.projectOf;
      const seated = this.present().some(
        (id) => this.groupOf(id) === HOME_COMPUTER && projectOf?.(id) === this.plan?.middle,
      );
      const middle = seated
        ? this.grouping?.projects.find((project) => project.id === this.plan?.middle)
        : undefined;
      return [
        { id: HOME_COMPUTER, name: middle?.name ?? "", reachable: true },
        ...this.steady([...groups.map((group) => ({ ...group, reachable: true })), ...held]),
      ];
    }
    this.arrival = [];
    return [{ id: HOME_COMPUTER, name: this.homeName, reachable: true }, ...this.machines()];
  }
  /**
   * `peers` in the order they joined the stage: one already there keeps its
   * place and a new one goes last. The board orders projects by when they were
   * added, so a project gaining crew would otherwise take a place among the
   * groups already seated and move every group after it to another wing or
   * page.
   */
  private steady<T extends { id: string }>(peers: readonly T[]): T[] {
    const byId = new Map(peers.map((peer) => [peer.id, peer]));
    this.arrival = this.arrival.filter((id) => byId.has(id));
    for (const peer of peers) if (!this.arrival.includes(peer.id)) this.arrival.push(peer.id);
    return this.arrival.flatMap((id) => byId.get(id) ?? []);
  }
  /** The other computers, in pairing order, and any removed one whose crew are still here. */
  private machines(): Array<Pick<ComputerCluster, "id" | "name" | "reachable" | "away">> {
    const list = this.devices
      .filter((d) => deviceRunsWork(d.kind) && !d.onThisMac)
      .slice()
      .sort((a, b) => a.pairedAt - b.pairedAt || a.id.localeCompare(b.id))
      .map((d) => ({
        id: d.id,
        name: d.name,
        reachable: d.inReach === true,
        ...(d.inReach !== true && d.updating
          ? { away: "updating" as const }
          : deviceConnecting(d)
            ? { away: "connecting" as const }
            : {}),
      }));
    // A removed computer's still-active last-known crew retain their identity.
    for (const id of this.present()) {
      const computer = this.computerOf(id);
      if (computer !== HOME_COMPUTER && !list.some((d) => d.id === computer))
        list.push({ id: computer, name: m.crewUnavailableComputer(), reachable: false });
    }
    return list;
  }
  /** The other groups on this page, in order. */
  private pagePeers(
    stage = this.computers(),
  ): Array<Pick<ComputerCluster, "id" | "name" | "reachable" | "away">> {
    const peers = this.perPage - 1;
    return stage.slice(1 + this.pageIndex * peers, 1 + (this.pageIndex + 1) * peers);
  }
  /**
   * Where each crewed computer on the page is headed: the wings. A cluster
   * keeps the wing it sits in; a new one joins the wing holding fewer, the
   * right on a tie, so the first sits right of the home formation and the
   * second left. They stack top to bottom within a wing in the page's order;
   * a computer with no crew keeps no seat. Every seat clears the home
   * formation's edge by the gap, and a wing's seats stand as far out as its
   * widest cluster needs.
   */
  private targets(): Map<string, Target> {
    const crewed = new Map<string, number>();
    for (const id of this.present()) {
      const computer = this.groupOf(id);
      crewed.set(computer, (crewed.get(computer) ?? 0) + 1);
    }
    const homeEdge = formationRadius(crewed.get(HOME_COMPUTER) ?? 0) + CLUSTER_LAYOUT.glyphPx;
    const radiusOf = (id: string) =>
      formationRadius(crewed.get(id) ?? 0) * CLUSTER_LAYOUT.sizeShare;
    const stage = this.computers();
    const seated = this.pagePeers(stage).filter((peer) => (crewed.get(peer.id) ?? 0) > 0);
    if (this.plan) {
      // Each cluster takes its wing anew when the stage groups by computer again.
      this.wings.clear();
      const targets = new Map<string, Target>();
      const groups = seated.map((peer) => ({ id: peer.id, radius: radiusOf(peer.id) }));
      const onStage = new Set(stage.map((peer) => peer.id));
      this.ellipseSeats(groups, onStage, homeEdge, targets);
      return targets;
    }
    // A cluster joining or leaving moves only its own wing's stack, by half a
    // step, as an orbit's crew re-space for one arriving; the other wing holds
    // still. A cluster keeps its wing while it has crew, on another page too,
    // since a seat goes with its page and Next computers then Previous
    // computers must bring every cluster back to its side; one whose crew all
    // left gives its wing up, and its first crewmate seats it anew. A cluster
    // that kept its seat on the ellipse while grouped by project keeps that
    // seat's side.
    for (const id of [...this.wings.keys()]) if (!crewed.get(id)) this.wings.delete(id);
    const sides = new Map<string, Side>();
    for (const peer of seated) {
      const side = this.wings.get(peer.id) ?? this.seats.get(peer.id)?.side;
      if (side) sides.set(peer.id, side);
    }
    const count = (side: Side) => [...sides.values()].filter((each) => each === side).length;
    for (const peer of seated)
      if (!sides.has(peer.id)) sides.set(peer.id, count(1) <= count(-1) ? 1 : -1);
    for (const [id, side] of sides) this.wings.set(id, side);
    const targets = new Map<string, Target>();
    const wing = (list: typeof seated, side: Side) => {
      if (list.length === 0) return;
      const widest = Math.max(...list.map((peer) => radiusOf(peer.id)));
      const step = 2 * widest + CLUSTER_LAYOUT.gapPx + CLUSTER_LAYOUT.stackPx;
      const x = side * (homeEdge + CLUSTER_LAYOUT.gapPx + widest);
      list.forEach((peer, j) => {
        targets.set(peer.id, {
          x,
          y: (j - (list.length - 1) / 2) * step,
          radius: radiusOf(peer.id),
          side,
        });
      });
    };
    wing(
      seated.filter((peer) => sides.get(peer.id) === 1),
      1,
    );
    wing(
      seated.filter((peer) => sides.get(peer.id) === -1),
      -1,
    );
    return targets;
  }
  /**
   * Project groups on an ellipse around the home formation with the box's
   * shape (`boxAspect`): the smallest one on which every group clears the
   * home formation's edge and its neighbours by the same gaps the wings
   * keep. Distances only grow with the ellipse, so bisection finds it.
   */
  private ellipseSeats(
    groups: ReadonlyArray<{ id: string; radius: number }>,
    onStage: ReadonlySet<string>,
    homeEdge: number,
    targets: Map<string, Target>,
  ): void {
    // A group keeps its slot while it stays on the stage, on another page
    // too, so another joining or leaving moves no one but by the ellipse's
    // own growth, and Next and Previous bring every group back where it sat.
    for (const id of [...this.slots.keys()]) if (!onStage.has(id)) this.slots.delete(id);
    if (groups.length === 0) {
      this.pathTarget = null;
      return;
    }
    // Groups claim their slots in page order, the order they joined the
    // stage, so one already on this page keeps its slot ahead of one moved
    // here from a later page by a group leaving; a group whose slot is taken,
    // or a newcomer, takes the first free slot.
    const taken = new Set<number>();
    const unseated = groups.filter((group) => {
      const slot = this.slots.get(group.id);
      if (slot === undefined || taken.has(slot)) return true;
      taken.add(slot);
      return false;
    });
    for (const group of unseated) {
      let slot = 0;
      while (taken.has(slot) && slot < ELLIPSE_SLOTS.length - 1) slot++;
      taken.add(slot);
      this.slots.set(group.id, slot);
    }
    const at = (k: number, i: number) => {
      const slot = this.slots.get(groups[i]?.id ?? "") ?? i;
      const angle = ((ELLIPSE_SLOTS[slot % ELLIPSE_SLOTS.length] ?? 0) * Math.PI) / 180;
      return { x: k * this.boxAspect * Math.cos(angle), y: k * Math.sin(angle) };
    };
    const fits = (k: number) =>
      groups.every((group, i) => {
        const p = at(k, i);
        if (Math.hypot(p.x, p.y) < homeEdge + CLUSTER_LAYOUT.gapPx + group.radius) return false;
        return groups.slice(0, i).every((other, j) => {
          const q = at(k, j);
          return (
            Math.hypot(p.x - q.x, p.y - q.y) >=
            group.radius + other.radius + CLUSTER_LAYOUT.gapPx + CLUSTER_LAYOUT.stackPx
          );
        });
      });
    let lo = 0;
    let hi = 1;
    while (!fits(hi) && hi < 1e6) hi *= 2;
    for (let n = 0; n < 40; n++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    this.pathTarget = { a: hi * this.boxAspect, b: hi };
    groups.forEach((group, i) => {
      const p = at(hi, i);
      targets.set(group.id, { x: p.x, y: p.y, radius: group.radius, side: p.x < 0 ? -1 : 1 });
    });
  }
  /**
   * The seats as they stand: each glides to its target on a spring when the
   * formations around it grow or shrink, and a new one appears in place.
   */
  private settleSeats(dt: number, settled: boolean): void {
    const targets = this.targets();
    for (const id of this.seats.keys()) if (!targets.has(id)) this.seats.delete(id);
    for (const [id, target] of targets) {
      let seat = this.seats.get(id);
      if (!seat) {
        seat = {
          x: new Spring(target.x, 0.7, 1),
          y: new Spring(target.y, 0.7, 1),
          radius: target.radius,
          side: target.side,
        };
        this.seats.set(id, seat);
      }
      seat.radius = target.radius;
      if (settled || dt === 0) {
        if (settled) {
          seat.x.x = target.x;
          seat.y.x = target.y;
          seat.x.v = 0;
          seat.y.v = 0;
        }
        continue;
      }
      seat.x.step(target.x, dt);
      seat.y.step(target.y, dt);
    }
  }
  clusters(): ComputerCluster[] {
    if (!this.multiple) return [];
    if (this.seats.size === 0) this.settleSeats(0, false);
    const [home, ...peers] = this.computers();
    const out: ComputerCluster[] = [];
    if (home) {
      const radius = formationRadius(super.present().length);
      out.push({ ...home, x: 0, y: 0, labelY: 224, radius });
    }
    for (const peer of peers) {
      const seat = this.seats.get(peer.id);
      if (!seat) continue;
      const x = seat.x.x;
      const y = seat.y.x;
      out.push({
        ...peer,
        x,
        y,
        labelY: y + seat.radius + CLUSTER_LAYOUT.labelPx,
        radius: seat.radius,
      });
    }
    return out;
  }
  /** The clusters that show their name: only those with crew on this page
   * and a name, and none while home's are the only crew. */
  labeled(): ComputerCluster[] {
    const crewed = new Set(this.present().map((id) => this.groupOf(id)));
    const named = this.clusters().filter((cluster) => crewed.has(cluster.id) && cluster.name);
    return named.some((cluster) => cluster.id !== HOME_COMPUTER) ? named : [];
  }
  /** The project groups that show their sun, each at its seat as it stands. */
  suns(): Array<ProjectSun & { name: string }> {
    return this.labeled()
      .filter((cluster) => cluster.id.startsWith(PROJECT_GROUP))
      .map(({ id, name, x, y }) => ({
        projectId: id.slice(PROJECT_GROUP.length),
        name,
        x,
        y,
      }));
  }
  /**
   * How far the scene reaches from the Firstmate's center, px, with the
   * clear air it keeps: the view fits the scene to the window's height from
   * it; the width comes from the room the panels leave (./sceneFrame.ts).
   */
  private sceneNeed(clusters: readonly ComputerCluster[]): {
    halfWidth: number;
    halfHeight: number;
  } {
    let halfWidth = 1;
    let halfHeight = 1;
    for (const cluster of clusters) {
      if (cluster.id === HOME_COMPUTER) continue;
      halfWidth = Math.max(
        halfWidth,
        Math.abs(cluster.x) + cluster.radius + CLUSTER_LAYOUT.sideMarginPx,
      );
      halfHeight = Math.max(
        halfHeight,
        Math.abs(cluster.y) + cluster.radius + CLUSTER_LAYOUT.endMarginPx,
      );
    }
    // The ellipse's bottom seat would sit on the page controls under the stage.
    if (this.plan && this.pages > 1) halfHeight += CLUSTER_LAYOUT.pagerPx;
    return { halfWidth, halfHeight };
  }
  private localTime(id: string): number {
    return this.locals.get(id)?.time ?? this.clock;
  }
  private local(id: string): LocalOrbit {
    const found = this.locals.get(id);
    if (found) return found;
    const local: LocalOrbit = {
      time: this.clock,
      last: this.clock,
      model: new CrewOrbit(
        this.clock,
        undefined,
        () => 0.5,
        "adaptive",
        // The home formation at a share of its size, around the cluster's
        // seat. Sparks, falls home and packets fly in screen space to the
        // ONE Firstmate (orbit.ts), never to an invisible remote character.
        (point) => {
          const cluster = this.positions.get(id);
          return {
            x: point.x * CLUSTER_LAYOUT.sizeShare + (cluster?.x ?? 0),
            y: point.y * CLUSTER_LAYOUT.sizeShare + (cluster?.y ?? 0),
            depth: point.depth,
          };
        },
      ),
    };
    local.model.subscribe(() => this.bump());
    this.locals.set(id, local);
    for (const [reviewer, builder] of this.reviewEdges) local.model.setReview(reviewer, builder);
    local.model.setCaptainWaits(this.captainIds);
    local.model.setPinned(this.pinnedIds);
    this.routeDependencies();
    return local;
  }
  private pendingDependencies: CenterCue[] = [];
  /** Split the board's waits onto the orbit that actually holds each crewmate. */
  override setDependencies(cues: readonly CenterCue[]): void {
    this.pendingDependencies = [...cues];
    this.routeDependencies();
  }
  /** Every wait between two crewmates; the ones that cross computers draw an arrow across the stage. */
  setWaits(waits: readonly CrewedWait[]): void {
    const key = (list: readonly CrewedWait[]) =>
      list.map((wait) => `${wait.waiterId}>${wait.blockerId}`).join();
    if (key(waits) === key(this.waits)) return;
    this.waits = [...waits];
    this.bump();
  }
  /**
   * The arrows between crewmates on different computers (captain, INF-556):
   * a wait in the quiet gray and a review in the working ember, with the
   * same reach. Nobody moves for them: each computer's orbit circles only
   * its own crew. A builder's merge hold on its own reviewer draws nothing,
   * as on one computer, and an end not on the stage draws nothing.
   */
  private acrossLinks(crew: OrbitFrame["crew"]): DependencyLink[] {
    const shown = new Set(crew.filter((c) => c.phase === "orbiting").map((c) => c.id));
    const across = (from: string, to: string) =>
      shown.has(from) && shown.has(to) && this.groupOf(from) !== this.groupOf(to);
    const links: DependencyLink[] = [];
    for (const [reviewer, builder] of this.reviewEdges)
      if (across(reviewer, builder))
        links.push({ fromId: reviewer, toId: builder, kind: "review" });
    for (const { waiterId, blockerId } of this.waits) {
      if (this.reviewEdges.get(blockerId) === waiterId) continue;
      if (this.reviewEdges.get(waiterId) === blockerId) continue;
      if (across(waiterId, blockerId))
        links.push({ fromId: waiterId, toId: blockerId, kind: "wait" });
    }
    return links;
  }
  /**
   * A program draws a copy of its ring in the group of each computer that
   * runs its parts, each copy with the crewmates running there (INF-1037,
   * the captain's choice A), so every crewmate stays where its work runs.
   * With none running, between stages, its rings stay where they were drawn,
   * or one at home.
   */
  override setPrograms(list: readonly Program[], now: number): void {
    this.programList = [...list];
    this.routePrograms(now);
  }
  private routePrograms(now: number): void {
    const byComputer = new Map<string, Program[]>();
    const placed = new Map<string, readonly string[]>();
    for (const program of this.programList) {
      const running = program.parts.filter((part) => part.state === "live");
      const live = [...new Set(running.map((part) => this.groupOf(part.id)))];
      const at = live.length > 0 ? live : (this.programAt.get(program.id) ?? [HOME_COMPUTER]);
      placed.set(program.id, at);
      for (const computer of at) {
        const parts = program.parts.filter(
          (part) => part.state !== "live" || this.groupOf(part.id) === computer,
        );
        const list = byComputer.get(computer) ?? [];
        // Each copy's gem counts the whole program's parts.
        list.push({ ...program, parts, share: programShare(program) });
        byComputer.set(computer, list);
      }
    }
    this.programAt = placed;
    super.setPrograms(byComputer.get(HOME_COMPUTER) ?? [], now);
    for (const id of byComputer.keys()) if (id !== HOME_COMPUTER) this.local(id);
    for (const [id, local] of this.locals)
      local.model.setPrograms(byComputer.get(id) ?? [], local.time);
  }
  private routeDependencies(): void {
    const byComputer = new Map<string, CenterCue[]>();
    for (const cue of this.pendingDependencies) {
      const computer = this.groupOf(cue.waiterId);
      const list = byComputer.get(computer) ?? [];
      list.push(cue);
      byComputer.set(computer, list);
    }
    super.setDependencies(byComputer.get(HOME_COMPUTER) ?? []);
    for (const [id, local] of this.locals) local.model.setDependencies(byComputer.get(id) ?? []);
  }
  override spawn(
    id: string,
    status: CrewStatus,
    now: number,
    settled = false,
    tier?: Slot,
    wait: CrewWait = null,
  ): void {
    // One leaving counts as new: it arrives anew (CrewOrbit.spawn).
    const existed = this.present().includes(id);
    const computer = this.groupOf(id);
    this.owners.set(id, computer);
    if (!existed) this.tiers.set(id, tier);
    if (computer === HOME_COMPUTER) {
      super.spawn(id, status, now, settled, tier, wait);
      return;
    }
    const local = this.local(computer);
    if (!existed) {
      delete local.frozen;
      delete local.lastFrame;
    }
    local.model.spawn(id, status, local.time, settled, tier, wait);
  }
  override setStatus(id: string, status: CrewStatus): void {
    if (this.isHome(id)) super.setStatus(id, status);
    else this.local(this.groupOf(id)).model.setStatus(id, status);
  }
  private captainIds: string[] = [];
  /** Every orbit hears the whole set; each paints only the crew it holds. */
  override setCaptainWaits(ids: Iterable<string>): void {
    this.captainIds = [...ids];
    super.setCaptainWaits(this.captainIds);
    for (const local of this.locals.values()) local.model.setCaptainWaits(this.captainIds);
  }
  private pinnedIds: string[] = [];
  /** Every orbit hears the whole list; each hangs only the crew it holds, as its own constellation. */
  override setPinned(ids: Iterable<string>): void {
    this.pinnedIds = [...ids];
    super.setPinned(this.pinnedIds);
    for (const local of this.locals.values()) local.model.setPinned(this.pinnedIds);
  }
  override setWait(id: string, wait: CrewWait): void {
    if (this.isHome(id)) super.setWait(id, wait);
    else this.local(this.groupOf(id)).model.setWait(id, wait);
  }
  override setTier(id: string, tier: Slot | undefined): void {
    this.tiers.set(id, tier);
    if (this.isHome(id)) super.setTier(id, tier);
    else this.local(this.groupOf(id)).model.setTier(id, tier);
  }
  override setReview(reviewer: string, builder: string | null): void {
    super.setReview(reviewer, builder);
    if (builder) this.reviewEdges.set(reviewer, builder);
    else this.reviewEdges.delete(reviewer);
    for (const local of this.locals.values()) local.model.setReview(reviewer, builder);
  }
  override signal(id: string, direction: PacketDirection, now: number): void {
    if (this.isHome(id)) {
      super.signal(id, direction, now);
      return;
    }
    const computer = this.groupOf(id);
    this.local(computer).model.signal(id, direction, this.localTime(computer));
  }
  override nudge(id: string, now: number): void {
    if (this.isHome(id)) {
      super.nudge(id, now);
      return;
    }
    const computer = this.groupOf(id);
    this.local(computer).model.nudge(id, this.localTime(computer));
  }
  override flicker(id: string, strength: number, now: number): void {
    if (this.isHome(id)) {
      super.flicker(id, strength, now);
      return;
    }
    const computer = this.groupOf(id);
    this.local(computer).model.flicker(id, strength, this.localTime(computer));
  }
  override leave(id: string, mode: LeaveMode, now: number): void {
    if (this.isHome(id)) {
      super.leave(id, mode, now);
      return;
    }
    const computer = this.groupOf(id);
    const local = this.local(computer);
    delete local.frozen;
    delete local.lastFrame;
    local.model.leave(id, mode, this.localTime(computer));
  }
  override settleBootRoster(now: number): void {
    super.settleBootRoster(now);
    for (const local of this.locals.values()) local.model.settleBootRoster(local.time);
  }
  override takeCues(): Cue[] {
    const legacy = super.takeCues();
    const cues = [...legacy, ...this.clusterCues];
    this.clusterCues = [];
    return cues;
  }
  override update(
    now: number,
    settled = false,
    rush = 0,
    warp: WarpFrame | null = null,
    supernova: SupernovaFrame | null = null,
    meteors: MeteorFrame | null = null,
  ): OrbitFrame {
    const dt = Math.min(Math.max(0, now - this.clock) / 1000, 0.05);
    this.clock = now;
    // A crewmate arriving or gone can change the middle project, and with it others' groups.
    if (this.grouping?.grouping === "project" && this.present().join() !== this.rosterKey)
      this.regroup();
    const legacy = super.update(now, settled, rush, warp, supernova, meteors);
    this.settleSeats(dt, settled);
    const clusters = this.clusters();
    this.positions = new Map(clusters.map((c) => [c.id, c]));
    const frames: OrbitFrame[] = [
      {
        ...legacy,
        crew: legacy.crew.map((c) => ({ ...c, computerId: HOME_COMPUTER })),
        programs: legacy.programs.map((p) => ({ ...p, computerId: HOME_COMPUTER })),
      },
    ];
    // Read before the orbits step: a project group's last fall home landing
    // in this step takes the group off the stage, and its cue must still go.
    const cueing = this.multiple;
    const peers = new Set(this.pagePeers().map((peer) => peer.id));
    for (const computer of this.computers()) {
      if (computer.id === HOME_COMPUTER) continue;
      const local = this.local(computer.id);
      const count = local.model.present().length;
      const glyph =
        count > CLUSTER_LAYOUT.crowdedCrew
          ? CLUSTER_LAYOUT.crowdedGlyphPx
          : CLUSTER_LAYOUT.crewGlyphPx;
      // The galaxy's arms read their room against the cluster's own glyph on screen.
      local.model.fleet.glyph = { px: glyph, share: CLUSTER_LAYOUT.sizeShare };
      const delta = Math.max(0, now - local.last);
      local.last = now;
      if (computer.reachable) {
        local.time += delta;
        delete local.frozen;
        delete local.frozenCenter;
      }
      if (!computer.reachable && !local.frozen) {
        local.frozen = local.lastFrame ?? local.model.update(local.time, true, 0);
        const center = this.positions.get(computer.id);
        local.frozenCenter = local.lastCenter ?? { x: center?.x ?? 0, y: center?.y ?? 0 };
      }
      // The black hole's rush, the warps, the supernova and the meteors stay at home: a remote cluster
      // orbits its own center, out of the Firstmate's pull.
      let frame = computer.reachable
        ? local.model.update(local.time, settled, 0)
        : (local.frozen ?? local.model.update(local.time, true, 0));
      if (computer.reachable) {
        local.lastFrame = frame;
        const center = this.positions.get(computer.id);
        local.lastCenter = { x: center?.x ?? 0, y: center?.y ?? 0 };
      } else {
        const center = this.positions.get(computer.id);
        const dx = (center?.x ?? 0) - (local.frozenCenter?.x ?? 0);
        const dy = (center?.y ?? 0) - (local.frozenCenter?.y ?? 0);
        frame = {
          ...frame,
          crew: frame.crew.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy })),
          orbits: frame.orbits.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy })),
          programs: frame.programs.map((p) => ({
            ...p,
            x: p.x + dx,
            y: p.y + dy,
            nodes: p.nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })),
          })),
          ...(frame.galaxy
            ? {
                galaxy: {
                  ...frame.galaxy,
                  // Dimmed with its crew: what an unreachable computer shows is last known.
                  dust: frame.galaxy.dust.map((d) => ({
                    ...d,
                    x: d.x + dx,
                    y: d.y + dy,
                    alpha: d.alpha * 0.45,
                  })),
                },
              }
            : {}),
        };
      }
      const visible = clusters.some((c) => c.id === computer.id);
      // A cue reaches the Firstmate from any computer on the page, including
      // the last crewmate's fall home, which leaves its computer unseated.
      const cues = local.model.takeCues();
      if (cueing && peers.has(computer.id) && computer.reachable) this.clusterCues.push(...cues);
      if (!this.multiple || !visible) continue;
      // Unknown activity is never guessed from old heat. Keep last-known
      // position and spin; no packets or review motion on an unreachable Mac.
      frame = {
        ...frame,
        crew: frame.crew.map((c) => ({
          ...c,
          computerId: computer.id,
          // The glyphs keep their size, with home's depth cue: nearer is
          // larger, shrinking only as the large fleet's galaxy arms fill.
          size:
            glyph *
            (0.84 + 0.32 * c.depth) *
            (c.galaxy ? local.model.fleet.glyphShare(c.plane ?? 0, c.galaxy.blend) : 1),
          ...(!computer.reachable
            ? {
                work: 0,
                wait: undefined,
                waitArc: undefined,
                job: undefined,
                activityUnknown: true,
                status: "idle" as const,
                alpha: c.alpha * 0.45,
                flicker: 0,
                flash: 0,
                nudge: 0,
                streak: undefined,
              }
            : {}),
        })),
        programs: frame.programs.map((p) => ({ ...p, computerId: computer.id })),
        packets: computer.reachable ? frame.packets : [],
      };
      frames.push(frame);
    }
    if (!this.multiple) {
      if (!cueing) this.clusterCues = [];
      return legacy;
    }
    // Center (home) crew and programs draw above other groups, far to near within each side.
    const byLayer = (
      a: { computerId?: string; depth: number },
      b: { computerId?: string; depth: number },
    ) =>
      Number((a.computerId ?? HOME_COMPUTER) === HOME_COMPUTER) -
        Number((b.computerId ?? HOME_COMPUTER) === HOME_COMPUTER) || a.depth - b.depth;
    return {
      ...legacy,
      clustered: true,
      scene: this.sceneNeed(clusters),
      suns: this.suns(),
      ...(this.pathTarget ? { projectPath: this.pathTarget } : {}),
      crew: frames.flatMap((f) => f.crew).sort(byLayer),
      orbits: frames.flatMap((f) => f.orbits),
      packets: frames.flatMap((f) => f.packets),
      programs: frames.flatMap((f) => f.programs).sort(byLayer),
      starJoins: frames.flatMap((f) => f.starJoins ?? []),
      ...(frames.some((f) => f.galaxy)
        ? {
            galaxy: {
              blend: Math.max(...frames.map((f) => f.galaxy?.blend ?? 0)),
              dust: frames.flatMap((f) => f.galaxy?.dust ?? []),
            },
          }
        : {}),
      links: [
        ...frames.flatMap((f) => f.links),
        ...this.acrossLinks(frames.flatMap((f) => f.crew)),
      ],
    };
  }
}
