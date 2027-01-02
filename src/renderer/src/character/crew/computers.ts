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
  groupParts,
  groupPlanOf,
  HOME_GROUP,
  PROJECT_GROUP,
  unitOf,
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
import type { OrganizationMark, ProjectSun } from "./orbitFrame";
import {
  fittedPages,
  onRing,
  onSeating,
  organizationRing,
  RING_REACH,
  type SeatBox,
  type Seating,
  type SeatRoom,
  type SeatUnit,
  seatPages,
  seatUnits,
} from "./projectSeats";
import { type Place, SeatGlide } from "./seatGlide";

export const HOME_COMPUTER = HOME_GROUP;
export const COMPUTERS_PER_PAGE = 6;
/**
 * By computer and project, the id of another computer's wing on the stage,
 * then the computer's id: the middle its project groups ring, where its
 * picture and name stand.
 * Never a group's id, so no crewmate sits in it.
 */
export const WING = "wing:";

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
  /**
   * The least a computer's own orbit reaches from its middle, px, so the
   * crew and their labels pass clear of its picture and name there (the
   * captain's answer on the review of INF-678: a minimum size for small
   * computer rings on the desktop).
   */
  middleClearPx: 120,
  /** A cluster crewmate's glyph, px, before the depth cue... */
  crewGlyphPx: 23,
  /** ...and once the cluster holds more crew than `crowdedCrew`. */
  crowdedGlyphPx: 18,
  crowdedCrew: 12,
  /** Half a glyph beyond the outer orbit: where a formation's edge is, px. */
  glyphPx: 13,
  /** A cluster's name sits this far under its edge, px. */
  labelPx: 20,
  /**
   * The first mate's computer's name sits this far under the first mate's
   * middle, px: just past its body, 0.27 of its 300 px at the largest its
   * expressions draw it, as another computer's name sits under its picture.
   */
  homeNamePx: 100,
  /** Room for that name between stacked clusters, on top of the gap, px. */
  stackPx: 22,
  /** Clear air the scene keeps from the room's sides, px... */
  sideMarginPx: 24,
  /** ...and from the top bar and the input, px. */
  endMarginPx: 44,
  /** Room the page controls take under the projects' ring, px. */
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
  /** A wing can hold several separate rings, so sharing a wing does not make a wait local. */
  cell?: string;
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
  /**
   * Whether the name stands in the middle of the cluster, under the
   * computer's picture, so its crew orbit something (the captain's ask on
   * INF-678): a computer's own cluster, or a wing whose groups ring an empty
   * middle. `labelY` is then the middle; otherwise the name's top, under it.
   */
  centered?: true;
  /** The cluster's outer orbit as painted, px. */
  radius: number;
  /** How near the viewer its place on the projects' ring is, 0..1, and the light its crew keep there (./seatGlide.ts). */
  near: number;
  light: number;
};
/** The share of its light a crewmate keeps while its computer is away. */
const AWAY_LIGHT = 0.45;
/** What is drawn of a crewmate whose computer is away: its activity is never guessed from old heat. */
const ACTIVITY_UNKNOWN = {
  work: 0,
  wait: undefined,
  waitArc: undefined,
  job: undefined,
  activityUnknown: true,
  status: "idle",
  flicker: 0,
  flash: 0,
  nudge: 0,
  streak: undefined,
} satisfies Partial<OrbitFrame["crew"][number]>;
/** A cluster's seat, which glides to each new place it is given. */
type Seat = { glide: SeatGlide; radius: number };
/** A wing: 1 right, -1 left. */
type Side = 1 | -1;
type Target = { at: Place; radius: number };
/**
 * A group on the stage, and the seat it takes: its own, or its organization's,
 * which its members share, or by computer and project its computer's wing.
 * `cell` is the ring it shares within that seat: the seat itself, except in a
 * wing, where an organization's projects on that computer share one.
 * `computer` is the computer its crew run on, by computer and project.
 */
type Peer = Pick<ComputerCluster, "id" | "name" | "reachable" | "away"> & {
  unit: string;
  cell: string;
  computer?: string;
};
const RING_SIZES = ["ring", "reach", "below"] as const;
/**
 * An organization's ring as it stands, or by computer and project another
 * computer's wing (`wing`, its reach and why it is away): its middle's seat,
 * and how far it reaches, each on a spring.
 */
type OrganizationSeat = {
  name: string;
  /** An organization's project ids, or a wing's group ids. */
  members: string[];
  /** An organization's own unit (`unitOf`), which names it on every computer that rings it. */
  organization?: string;
  /** The computer whose wing an organization's ring is in. */
  wingOf?: string;
  wing?: Pick<ComputerCluster, "reachable" | "away">;
  glide: SeatGlide;
  sizes: Record<(typeof RING_SIZES)[number], Spring>;
};
type OrganizationTarget = {
  name: string;
  members: string[];
  organization?: string;
  wingOf?: string;
  wing?: Pick<ComputerCluster, "reachable" | "away">;
  at: Place;
  sizes: Record<(typeof RING_SIZES)[number], number>;
};
/** The light a project's crew keep at `near` on the ring: the crew's own cue on a tilted orbit (./orbit.ts). */
const lightAt = (near: number) => 0.68 + 0.32 * near;
/** A size that glides as a seat does (./seatGlide.ts). */
const glider = (value: number) => new Spring(value, 0.7, 1);
function settleTo(spring: Spring, target: number, dt: number, settled: boolean): void {
  if (settled) {
    spring.x = target;
    spring.v = 0;
  } else if (dt > 0) spring.step(target, dt);
}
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
  /** While grouping by project, the groups in the order they joined the stage (`steady`)... */
  private arrival: string[] = [];
  /** ...the seats, where an organization's members share one... */
  private unitArrival: string[] = [];
  /** ...and the rings within a seat, where a wing's organizations each share one. */
  private cellArrival: string[] = [];
  private organizationSeats = new Map<string, OrganizationSeat>();
  private organizationTargets = new Map<string, OrganizationTarget>();
  /** The rings and wings the last frame held, whose names the view has been told to draw. */
  private announcedRings = "[]";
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
  /** Grouping by project, by computer and project, or not at all, when Appearance asks for it (./crewGroups.ts); null groups by computer. */
  private grouping: CrewGroupingInput | null = null;
  /** The board's own reading, which alone says a closing crewmate's row has gone (`groupOf`). */
  private boardProjectOf: CrewGroupingInput["projectOf"] = () => undefined;
  private plan: GroupPlan | null = null;
  /** The crew box's size: the room the projects' ring fills (`setBox`); null before the stage has measured it. */
  private box: SeatBox | null = null;
  /** Set by the stage's first measure: the next frame seats every group where the box puts it. */
  private landing = false;
  /** Whether the last frame was a settled one, as reduced motion paints. */
  private still = false;
  /** The project groups of each page, for the groups, radii and box `pagesKey` names (`projectPages`). */
  private pagesOf: { key: string; pages: string[][] } = { key: "", pages: [[]] };
  /** The page's seating, for the seats and room `key` names: every frame asks for it. */
  private seatingOf: { key: string; seating: Seating } | null = null;
  /** Grouped by computer, each cluster's wing, or by computer and project each computer's, kept while it has crew (`sidesOf`). */
  private wings = new Map<string, Side>();
  /** The page's seating while the crew sit round the first mate's ring; null with no group seated on it. */
  private seating: Seating | null = null;
  /** The ring's line as it stands, each half axis on a spring. */
  private path: { across: Spring; down: Spring } | null = null;
  /** The scene's half height last frame: what it reached, what it was drawn at, and the seating it came from. */
  private height: { reach: number; off: Spring; from: Seating | null } | null = null;
  /** With two computers on the stage, the middle of what the two draw, px right of the first mate's center; 0 otherwise (`spread`). */
  private middle = 0;
  private rosterKey = "";
  /** The projects the crew web places the crew by (`setProjectOf`), before a task's own word. */
  private webProjects: ReadonlyMap<string, string> = new Map();
  private sharedProjects: ReadonlyMap<string, string> = new Map();
  constructor(now: number, random: () => number = Math.random) {
    super(now, undefined, random, "adaptive");
    this.clock = now;
  }
  get multiple(): boolean {
    return this.computers().length > 1 && this.present().every((id) => this.placement.has(id));
  }
  /** Whether the crew sit by project now: chosen, and the board names its projects. */
  get byProject(): boolean {
    return this.plan !== null && !this.plan.none && !this.plan.split;
  }
  /** Whether the crew sit by computer and then project now: chosen, and the board names its projects. */
  get split(): boolean {
    return this.plan?.split === true;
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
    this.shareProjects();
    if (this.grouping && this.present().includes(id)) this.regroup();
  }
  /**
   * The crew box's size, px, as the stage has room for it. While grouping by
   * project the ring round the first mate stretches to fill it, still tilted,
   * so a wide box gets a long ring and a narrow one a tall one.
   */
  setBox(width: number, height: number): void {
    if (!(width > 0) || !(height > 0)) return;
    // Quantized so a panel gliding open does not restart every seat's spring each frame.
    const step = (value: number) => Math.max(16, Math.floor(value / 16) * 16);
    const box = { width: step(width), height: step(height) };
    if (this.box?.width === box.width && this.box.height === box.height) return;
    const before = this.pages;
    // The unmeasured seats show for one frame at most, so the first box lands
    // the groups where it puts them instead of gliding them out for a second.
    if (!this.box) this.landing = true;
    this.box = box;
    // The box is measured after the frame is laid out. A still stage has no
    // next frame, so while each computer holds a wing it asks for one: left
    // alone, the next change of any kind, such as a computer going out of
    // reach, would move every group. By project and with No grouping that
    // change seats the crew anew anyway, and its frame takes the room.
    const wings = !this.plan || this.split;
    if ((this.still && wings) || this.pages !== before) this.bump();
  }
  /** Each crewmate's project for the crew web, at home and in every cluster. */
  override setProjectOf(projects: ReadonlyMap<string, string>): void {
    this.webProjects = projects;
    this.shareProjects();
  }
  private shareProjects(): void {
    // A task's own change names its project ahead of the board, as for grouping.
    this.sharedProjects = new Map([...this.webProjects, ...this.projectIds]);
    super.setProjectOf(this.sharedProjects);
    for (const local of this.locals.values()) local.model.setProjectOf(this.sharedProjects);
  }
  get page(): number {
    return Math.min(this.pageIndex, this.pages - 1);
  }
  get pages(): number {
    const stage = this.computers();
    if (this.plan) return this.projectPages(stage).length;
    return Math.max(1, Math.ceil((stage.length - 1) / (COMPUTERS_PER_PAGE - 1)));
  }
  setPage(page: number): void {
    const next = Math.max(0, Math.min(this.pages - 1, page));
    if (next === this.page) return;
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
        delete old.lastCenter;
      }
    }
    this.owners.set(id, after);
    if (after === HOME_COMPUTER)
      super.spawn(id, status ?? "idle", this.clock, settled, this.tiers.get(id), wait);
    else {
      const next = this.local(after);
      delete next.frozen;
      delete next.lastFrame;
      delete next.lastCenter;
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
   * its project's, or with no grouping the first mate's ring; for one whose
   * computer is away, see ./crewGroups.ts.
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
      (!crew.away || this.plan.split) &&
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
   * or, except by computer and project, a computer leaving or regaining reach.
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
  private computers(): Peer[] {
    if (this.plan) {
      // A computer keeps its group while it holds crew: away ones, and ones
      // whose project the board does not name yet.
      const machines = new Map(this.machines().map((machine) => [machine.id, machine]));
      const held = [...machines.values()].filter((computer) =>
        this.present().some((id) => this.groupOf(id) === computer.id),
      );
      // A project group whose last crewmate is leaving stays listed, so its
      // orbit keeps stepping until the fall home's cue reaches the first mate.
      const listed = new Set(this.plan.groups.map((group) => group.id));
      for (const [id, group] of this.owners)
        if (group.startsWith(PROJECT_GROUP) && this.locals.get(group)?.model.has(id))
          listed.add(group);
      // By computer and project another computer's groups take its wing as
      // their seat, and its own group (crew whose project is not named yet)
      // keeps no name: the wing names the computer, and says why it is away.
      const groups = (this.grouping?.projects ?? []).flatMap((project) =>
        [...listed]
          .map((id) => ({ id, ...groupParts(id) }))
          .filter((group) => group.project === project.id)
          .map(({ id, computer }) => ({
            id,
            name: project.name,
            unit: computer === HOME_COMPUTER ? unitOf(project) : computer,
            cell:
              computer === HOME_COMPUTER
                ? unitOf(project)
                : JSON.stringify([unitOf(project), computer]),
            computer,
            reachable: computer === HOME_COMPUTER || machines.get(computer)?.reachable === true,
          })),
      );
      if (this.plan.split) {
        return [
          this.homePeer(this.homeName),
          ...this.steady([
            ...groups,
            ...held.map((computer) => ({ ...computer, name: "", computer: computer.id })),
          ]),
        ];
      }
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
      return [this.homePeer(middle?.name ?? ""), ...this.steady([...groups, ...held])];
    }
    this.arrival = [];
    this.unitArrival = [];
    this.cellArrival = [];
    return [this.homePeer(this.homeName), ...this.machines()];
  }
  private homePeer(name: string): Peer {
    return { id: HOME_COMPUTER, unit: HOME_COMPUTER, cell: HOME_COMPUTER, name, reachable: true };
  }
  /**
   * `peers` in the order they joined the stage: one already there keeps its
   * place and a new one goes last. The board orders projects by when they were
   * added, so a project gaining crew would otherwise take a place among the
   * groups already seated and move every group after it to another wing or
   * page. An organization's groups stand together, where the first of them to
   * come holds its seat or its ring in a wing, and keep their own order within
   * it.
   */
  private steady(peers: readonly Peer[]): Peer[] {
    const byId = new Map(peers.map((peer) => [peer.id, peer]));
    const units = new Set(peers.map((peer) => peer.unit));
    this.arrival = this.arrival.filter((id) => byId.has(id));
    this.unitArrival = this.unitArrival.filter((unit) => units.has(unit));
    const cells = new Set(peers.map((peer) => peer.cell));
    this.cellArrival = this.cellArrival.filter((cell) => cells.has(cell));
    for (const { id, unit, cell } of peers) {
      if (!this.arrival.includes(id)) this.arrival.push(id);
      if (!this.unitArrival.includes(unit)) this.unitArrival.push(unit);
      if (!this.cellArrival.includes(cell)) this.cellArrival.push(cell);
    }
    const inOrder = this.arrival.flatMap((id) => byId.get(id) ?? []);
    const inCells = this.cellArrival.flatMap((cell) =>
      inOrder.filter((peer) => peer.cell === cell),
    );
    return this.unitArrival.flatMap((unit) => inCells.filter((peer) => peer.unit === unit));
  }
  /** The other computers, in pairing order, and any removed one whose crew are still here. */
  private machines(): Peer[] {
    const list = this.devices
      .filter((d) => deviceRunsWork(d.kind) && !d.onThisMac)
      .slice()
      .sort((a, b) => a.pairedAt - b.pairedAt || a.id.localeCompare(b.id))
      .map((d) => ({
        id: d.id,
        unit: d.id,
        cell: d.id,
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
        list.push({
          id: computer,
          unit: computer,
          cell: computer,
          name: m.crewUnavailableComputer(),
          reachable: false,
        });
    }
    return list;
  }
  /** The other groups on this page, in order. */
  private pagePeers(stage = this.computers()): Peer[] {
    if (this.plan) {
      const pages = this.projectPages(stage);
      const seated = new Set(pages[Math.min(this.pageIndex, pages.length - 1)]);
      return stage.slice(1).filter((peer) => seated.has(peer.id));
    }
    const peers = COMPUTERS_PER_PAGE - 1;
    return stage.slice(1 + this.page * peers, 1 + (this.page + 1) * peers);
  }
  /** How many crewmates each group holds. */
  private crewed(): Map<string, number> {
    const crewed = new Map<string, number>();
    for (const id of this.present()) {
      const computer = this.groupOf(id);
      crewed.set(computer, (crewed.get(computer) ?? 0) + 1);
    }
    return crewed;
  }
  /** The home formation's edge, which every other group clears. */
  private homeEdge(crewed: ReadonlyMap<string, number>): number {
    return formationRadius(crewed.get(HOME_COMPUTER) ?? 0) + CLUSTER_LAYOUT.glyphPx;
  }
  /**
   * The seats `peers` take, in order, and the rings within each (`Peer.cell`):
   * an organization's crewed members share one (`organizationRing`). A seat of
   * one cell is that cell; a wing's cells sit on a ring round its middle.
   */
  private units(peers: readonly Peer[], crewed: ReadonlyMap<string, number>) {
    const gathered = (list: readonly Peer[], by: "unit" | "cell") => {
      const out = new Map<string, Peer[]>();
      for (const peer of list) out.set(peer[by], [...(out.get(peer[by]) ?? []), peer]);
      return [...out];
    };
    const withCrew = (list: readonly Peer[]) =>
      list.filter((peer) => (crewed.get(peer.id) ?? 0) > 0);
    return gathered(peers, "unit").map(([id, members]) => {
      const cells = gathered(members, "cell").map(([cell, inCell]) => {
        const held = withCrew(inCell);
        const radii = held.map((peer) => this.groupRadius(crewed, peer.id));
        return { id: cell, held, radii, ring: organizationRing(radii) };
      });
      const held = cells.flatMap((cell) => cell.held);
      const crewedCells = cells.filter((cell) => cell.held.length > 0);
      // A wing's middle holds its computer's picture and name, kept clear as
      // a computer's own cluster keeps them: an organization alone there
      // stands off the middle rather than round it.
      const wing = this.isWing(members);
      const ring = wing
        ? organizationRing(
            crewedCells.map((cell) => cell.ring.reach),
            CLUSTER_LAYOUT.middleClearPx,
            crewedCells.some((cell) => cell.held.length > 1),
          )
        : organizationRing(cells[0]?.radii ?? []);
      return { id, members, held, cells: wing ? crewedCells : cells, ring, radius: ring.reach };
    });
  }
  /** Whether a seat's groups are another computer's, by computer and project: its wing. */
  private isWing(members: readonly Peer[]): boolean {
    return this.split && members.some((peer) => (peer.computer ?? HOME_COMPUTER) !== HOME_COMPUTER);
  }
  /** How far a group's formation reaches from its seat. */
  private groupRadius(crewed: ReadonlyMap<string, number>, id: string): number {
    const count = crewed.get(id) ?? 0;
    return formationRadius(count) * this.shareOf(id, count);
  }
  /**
   * A group's share of the home formation's size: half, or for a computer's
   * own group, whose middle holds its picture and name, at least what keeps
   * its orbit `middleClearPx` out. A project's group keeps half, its sun in
   * the middle.
   */
  private shareOf(id: string, count: number): number {
    if (id.startsWith(PROJECT_GROUP)) return CLUSTER_LAYOUT.sizeShare;
    const formation = formationRadius(count);
    return Math.max(CLUSTER_LAYOUT.sizeShare, CLUSTER_LAYOUT.middleClearPx / formation);
  }
  private seatRoom(homeEdge: number, aside: number): SeatRoom {
    return {
      homeEdge,
      box: this.box,
      aside,
      layout: CLUSTER_LAYOUT,
    };
  }
  /** The ids of each page's project groups (`seatPages`). */
  private projectPages(stage: readonly Peer[]): string[][] {
    const crewed = this.crewed();
    const peers = stage.slice(1);
    const key = [
      peers.map((peer) => `${peer.id}:${peer.cell}:${crewed.get(peer.id) ?? 0}`).join(),
      crewed.get(HOME_COMPUTER) ?? 0,
      this.box?.width,
      this.box?.height,
      this.split,
    ].join("|");
    if (this.pagesOf.key === key) return this.pagesOf.pages;
    const units = this.units(peers, crewed);
    const members = new Map(units.map((unit) => [unit.id, unit.members.map((peer) => peer.id)]));
    const paged = (list: readonly (typeof units)[number][]) =>
      seatPages(list).map((page) => page.flatMap((unit) => members.get(unit.id) ?? []));
    // By computer and project, a page holds as many of the ring's seats round
    // the first mate as fit the room the wings leave it (`fittedPages`), and
    // five other computers' wings, each paged in its order.
    const wing = (unit: (typeof units)[number]) => this.isWing(unit.members);
    const seats = this.split
      ? this.fittedSeats(
          units.filter((unit) => !wing(unit)),
          units.filter((unit) => wing(unit) && unit.held.length > 0),
          crewed,
        ).map((page) => page.flatMap((unit) => members.get(unit.id) ?? []))
      : paged(units);
    const wings = this.split ? paged(units.filter(wing)) : [];
    const pages = Array.from({ length: Math.max(seats.length, wings.length) }, (_, i) => [
      ...(seats[i] ?? []),
      ...(wings[i] ?? []),
    ]);
    this.pagesOf = { key, pages: pages.length > 0 ? pages : [[]] };
    return this.pagesOf.pages;
  }
  /**
   * The pages of the ring round the first mate By computer and project. Each
   * side keeps the room the widest crewed wing takes, or half of it beside
   * one wing alone, as `wingTargets` seats them.
   */
  private fittedSeats<Unit extends SeatUnit>(
    ringUnits: readonly Unit[],
    wingUnits: readonly SeatUnit[],
    crewed: ReadonlyMap<string, number>,
  ): Unit[][] {
    const widest = Math.max(0, ...wingUnits.map((unit) => unit.radius));
    const wingRoom = widest > 0 ? CLUSTER_LAYOUT.gapPx + 2 * widest : 0;
    const aside = wingUnits.length === 1 ? wingRoom / 2 : wingRoom;
    return fittedPages(ringUnits, this.seatRoom(this.homeEdge(crewed), aside));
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
    this.middle = 0;
    const crewed = this.crewed();
    const homeEdge = this.homeEdge(crewed);
    const radiusOf = (id: string) => this.groupRadius(crewed, id);
    const stage = this.computers();
    const seated = this.pagePeers(stage).filter((peer) => (crewed.get(peer.id) ?? 0) > 0);
    if (this.split) return this.wingTargets(this.units(seated, crewed), homeEdge);
    if (this.plan) {
      // Each cluster takes its wing anew when the stage groups by computer again.
      this.wings.clear();
      return this.projectTargets(this.units(seated, crewed), homeEdge);
    }
    this.organizationTargets.clear();
    this.seating = null;
    const sides = this.sidesOf(
      seated.map((peer) => peer.id),
      new Set([...crewed.keys()].filter((id) => (crewed.get(id) ?? 0) > 0)),
      (id) => this.seats.get(id)?.glide.place(),
    );
    const targets = new Map<string, Target>();
    const wing = (list: typeof seated, side: Side) => {
      if (list.length === 0) return;
      const widest = Math.max(...list.map((peer) => radiusOf(peer.id)));
      const step = 2 * widest + CLUSTER_LAYOUT.gapPx + CLUSTER_LAYOUT.stackPx;
      const x =
        side *
        (seated.length === 1
          ? this.spread(homeEdge, widest, side)
          : homeEdge + CLUSTER_LAYOUT.gapPx + widest);
      list.forEach((peer, j) => {
        const place = { x, y: (j - (list.length - 1) / 2) * step, near: 0.5, light: 1 };
        targets.set(peer.id, { at: place, radius: radiusOf(peer.id) });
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
   * Grouped by computer with one other computer on the stage, how far its
   * seat stands from the first mate's center, px: the room's width shared
   * evenly between the gap and the two sides beyond the scene's clear air,
   * never nearer than its usual seat; and the two formations' middle, which
   * the scene keeps at the room's middle (the captain's ask on INF-747).
   */
  private spread(homeEdge: number, radius: number, side: Side): number {
    const edge = radius + CLUSTER_LAYOUT.glyphPx;
    const spare = this.box
      ? this.box.width - 2 * (homeEdge + edge + CLUSTER_LAYOUT.sideMarginPx)
      : 0;
    const x = Math.max(homeEdge + CLUSTER_LAYOUT.gapPx + radius, homeEdge + spare / 3 + edge);
    this.middle = (side * (x + edge - homeEdge)) / 2;
    return x;
  }
  /**
   * Each seat's wing. A cluster joining or leaving moves only its own wing's
   * stack, by half a step, as an orbit's crew re-space for one arriving; the
   * other wing holds still. A seat keeps its wing while it `holds` crew, on
   * another page too, since a seat goes with its page and Next computers then
   * Previous computers must bring every cluster back to its side; one whose
   * crew all left gives its wing up, and its first crewmate seats it anew. A
   * seat that `stood` somewhere before, as a cluster on the ring while
   * grouped by project, keeps the side it stands on.
   */
  private sidesOf(
    ids: readonly string[],
    holds: ReadonlySet<string>,
    stood: (id: string) => { x: number } | undefined,
  ): Map<string, Side> {
    for (const id of [...this.wings.keys()]) if (!holds.has(id)) this.wings.delete(id);
    const sides = new Map<string, Side>();
    for (const id of ids) {
      const at = stood(id);
      const side = this.wings.get(id) ?? (at && (at.x < 0 ? -1 : 1));
      if (side) sides.set(id, side);
    }
    const count = (side: Side) => [...sides.values()].filter((each) => each === side).length;
    for (const id of ids) if (!sides.has(id)) sides.set(id, count(1) <= count(-1) ? 1 : -1);
    for (const [id, side] of sides) this.wings.set(id, side);
    return sides;
  }
  /**
   * By computer and project (INF-675's Design C), each group's target: the
   * first mate's computer's project groups on the ring round the first mate
   * (`projectTargets`), and each other computer's on a small ring of
   * their own, its wing, left or right beyond that ring as a cluster sits by
   * computer (`sidesOf`). The ring round the first mate fills the room the
   * wings leave it.
   */
  private wingTargets(
    units: ReturnType<ComputerOrbits["units"]>,
    homeEdge: number,
  ): Map<string, Target> {
    const wingUnits = units.filter((unit) => this.isWing(unit.members));
    const ringUnits = units.filter((unit) => !this.isWing(unit.members));
    const sides = this.sidesOf(
      wingUnits.map((unit) => unit.id),
      new Set(
        this.present()
          .map((id) => this.computerOf(id))
          .filter((computer) => computer !== HOME_COMPUTER),
      ),
      (id) => this.organizationSeats.get(WING + id)?.glide.place(),
    );
    const widestOf = (side: Side) =>
      Math.max(0, ...wingUnits.filter((unit) => sides.get(unit.id) === side).map((u) => u.radius));
    const wingRoom = Math.max(
      ...([1, -1] as const).map((side) =>
        widestOf(side) > 0 ? CLUSTER_LAYOUT.gapPx + 2 * widestOf(side) : 0,
      ),
    );
    // One other computer's wing: the ring keeps half the wing's room on each
    // side, so the ring and the wing together fill the room, their middle at
    // its middle (the captain's ask on INF-747).
    const lone = wingUnits.length === 1;
    const targets = this.projectTargets(ringUnits, homeEdge, lone ? wingRoom / 2 : wingRoom);
    if (lone) this.middle = ((sides.get(wingUnits[0]?.id ?? "") ?? 1) * wingRoom) / 2;
    const ringWidest = Math.max(0, ...ringUnits.map((unit) => unit.radius));
    const edge = this.seating
      ? (this.seating.across + ringWidest) * RING_REACH.x + CLUSTER_LAYOUT.glyphPx
      : homeEdge;
    const machines = new Map(this.machines().map((machine) => [machine.id, machine]));
    for (const side of [1, -1] as const) {
      const list = wingUnits.filter((unit) => sides.get(unit.id) === side);
      if (list.length === 0) continue;
      const widest = widestOf(side);
      const step = 2 * widest + CLUSTER_LAYOUT.gapPx + CLUSTER_LAYOUT.stackPx;
      const x = side * (edge + CLUSTER_LAYOUT.gapPx + widest);
      list.forEach((unit, j) => {
        const seat = { x, y: (j - (list.length - 1) / 2) * step, near: 0.5, light: 1 };
        unit.cells.forEach((cell, c) => {
          this.seatCell(targets, cell, this.around(seat, unit.ring, c), cell.id, unit.id);
        });
        const machine = machines.get(unit.id);
        this.organizationTargets.set(WING + unit.id, {
          name: machine?.name ?? m.crewUnavailableComputer(),
          members: unit.held.map((peer) => peer.id),
          wing: {
            reachable: machine?.reachable ?? false,
            ...(machine?.away ? { away: machine.away } : {}),
          },
          at: seat,
          sizes: unit.ring,
        });
      });
    }
    return targets;
  }
  /**
   * Each project group's target: its seat on the ring round the first mate
   * (`seatUnits`), or its place on its organization's ring, whose middle holds
   * that seat. Both rings hold still: a project's
   * sun is a button a person aims at.
   */
  private projectTargets(
    units: ReturnType<ComputerOrbits["units"]>,
    homeEdge: number,
    aside = 0,
  ): Map<string, Target> {
    const targets = new Map<string, Target>();
    this.organizationTargets.clear();
    this.seating = null;
    if (units.length === 0) return targets;
    const pager = this.pages > 1 ? CLUSTER_LAYOUT.pagerPx : 0;
    const key = [
      units.map(({ id, radius }) => `${id}:${radius}`).join(),
      homeEdge,
      this.box?.width,
      this.box?.height,
      pager,
      aside,
    ].join("|");
    if (this.seatingOf?.key !== key)
      this.seatingOf = { key, seating: seatUnits(units, this.seatRoom(homeEdge, aside), pager) };
    const { seating } = this.seatingOf;
    this.seating = seating;
    for (const unit of units) {
      const { x, y, near } = onSeating(seating, seating.angles.get(unit.id) ?? 0);
      const seat = { x, y, near, light: lightAt(near) };
      for (const cell of unit.cells) this.seatCell(targets, cell, seat, unit.id);
    }
    return targets;
  }
  /** The place of the `index`th member of a ring round `middle`. */
  private around(
    middle: Place,
    { ring, angles }: { ring: number; angles: readonly number[] },
    index: number,
  ): Place {
    const { x, y } = onRing(angles[index] ?? 0, ring);
    return { ...middle, x: middle.x + x, y: middle.y + y };
  }
  /**
   * One cell's groups on their ring round `middle`, and with two or more of one
   * organization its mark there, under `id`.
   */
  private seatCell(
    targets: Map<string, Target>,
    cell: ReturnType<ComputerOrbits["units"]>[number]["cells"][number],
    middle: Place,
    id: string,
    wingOf?: string,
  ): void {
    cell.held.forEach((peer, i) => {
      targets.set(peer.id, { at: this.around(middle, cell.ring, i), radius: cell.radii[i] ?? 0 });
    });
    const first = cell.held[0];
    if (!first || cell.held.length < 2) return;
    const projects = cell.held.map((peer) => groupParts(peer.id).project);
    const project = this.grouping?.projects.find((each) => each.id === projects[0]);
    const organization = project && unitOf(project);
    const name = organization && this.organizationName(organization);
    if (organization === undefined || name === undefined) return;
    this.organizationTargets.set(id, {
      name,
      organization,
      ...(wingOf ? { wingOf } : {}),
      members: projects,
      at: middle,
      sizes: cell.ring,
    });
  }
  private organizationName(unit: string): string | undefined {
    return this.grouping?.projects.find((project) => unitOf(project) === unit)?.organization?.name;
  }
  /**
   * The seats as they stand: each glides to a new place when the formations
   * around it grow or shrink, and a new one appears in place.
   */
  private settleSeats(dt: number, settled: boolean): void {
    const targets = this.targets();
    for (const id of this.seats.keys()) if (!targets.has(id)) this.seats.delete(id);
    for (const [id, { at, radius }] of targets) {
      const seat = this.seats.get(id);
      if (!seat) {
        this.seats.set(id, { glide: new SeatGlide(at), radius });
        continue;
      }
      seat.radius = radius;
      seat.glide.aim(at, dt, settled);
    }
    this.settleOrganizations(dt, settled);
    this.settlePath(dt, settled);
  }
  /** Each organization's ring, gliding as its members do, so they stay on it. */
  private settleOrganizations(dt: number, settled: boolean): void {
    for (const id of this.organizationSeats.keys())
      if (!this.organizationTargets.has(id)) this.organizationSeats.delete(id);
    for (const [id, target] of this.organizationTargets) {
      const { name, members, organization, wingOf, wing, at, sizes } = target;
      const kept = this.organizationSeats.get(id);
      if (!kept) {
        this.organizationSeats.set(id, {
          name,
          members,
          ...(organization ? { organization } : {}),
          ...(wingOf ? { wingOf } : {}),
          ...(wing ? { wing } : {}),
          glide: new SeatGlide(at),
          sizes: {
            ring: glider(sizes.ring),
            reach: glider(sizes.reach),
            below: glider(sizes.below),
          },
        });
        continue;
      }
      kept.name = name;
      kept.members = members;
      if (organization) kept.organization = organization;
      if (wing) kept.wing = wing;
      else delete kept.wing;
      kept.glide.aim(at, dt, settled);
      for (const size of RING_SIZES) settleTo(kept.sizes[size], sizes[size], dt, settled);
    }
  }
  /** The line the seats stand on, gliding as they do. */
  private settlePath(dt: number, settled: boolean): void {
    if (!this.seating) {
      this.path = null;
      return;
    }
    const { across, down } = this.seating;
    this.path ??= { across: glider(across), down: glider(down) };
    settleTo(this.path.across, across, dt, settled);
    settleTo(this.path.down, down, dt, settled);
  }
  clusters(): ComputerCluster[] {
    if (!this.multiple) return [];
    if (this.seats.size === 0) this.settleSeats(0, false);
    const [home, ...peers] = this.computers();
    const out: ComputerCluster[] = [];
    if (home) {
      const radius = formationRadius(super.present().length);
      // The first mate's computer's name, where it shows, sits under the
      // first mate (the captain: "name goes to below center icon, like zm4
      // is"); By project the middle project's name sits under its formation.
      const labelY = this.byProject
        ? Math.max(224, this.ringWidest() + CLUSTER_LAYOUT.labelPx)
        : CLUSTER_LAYOUT.homeNamePx;
      out.push({ ...home, x: 0, y: 0, labelY, radius, near: 0.5, light: 1 });
    }
    for (const peer of peers) {
      const seat = this.seats.get(peer.id);
      if (!seat) continue;
      const place = seat.glide.place();
      // A project group's middle holds its sun, and its name goes under it.
      const computer = !peer.id.startsWith(PROJECT_GROUP);
      out.push({
        ...peer,
        ...place,
        labelY: computer ? place.y : place.y + seat.radius + CLUSTER_LAYOUT.labelPx,
        ...(computer ? { centered: true as const } : {}),
        radius: seat.radius,
      });
    }
    for (const [id, seat] of this.organizationSeats) {
      if (!seat.wing) continue;
      const place = seat.glide.place();
      const reach = seat.sizes.reach.x;
      // A wing of one project group seats it in the middle, where its sun
      // stands, so the name goes under the lowest that group reaches; the
      // computer's own group has no sun, so its name stays there.
      const ringed =
        seat.members.length > 1 || !seat.members.some((id) => id.startsWith(PROJECT_GROUP));
      out.push({
        id,
        name: seat.name,
        ...seat.wing,
        ...place,
        labelY: ringed ? place.y : place.y + reach + CLUSTER_LAYOUT.labelPx,
        ...(ringed ? { centered: true as const } : {}),
        radius: reach,
        light: 1,
      });
    }
    return out;
  }
  /** The widest project group seated on the ring round the first mate, px. */
  private ringWidest(): number {
    let widest = 0;
    for (const [id, seat] of this.seats)
      if (id.startsWith(PROJECT_GROUP) && groupParts(id).computer === HOME_COMPUTER)
        widest = Math.max(widest, seat.radius);
    return widest;
  }
  /**
   * The clusters that show their name: only those with crew on this page
   * and a name, and none while home's are the only crew. The window on the
   * first mate's computer shows no This computer (the captain's ask on
   * INF-678); a window on another computer still names it, and By project
   * the first mate's ring takes the middle project's name.
   */
  labeled(): ComputerCluster[] {
    const crewed = new Set(this.present().map((id) => this.groupOf(id)));
    const clusters = this.clusters();
    const homeNamed = this.homeName !== HERE.This;
    if (this.split) {
      // A wing has no crew of its own, its groups do; the first mate's
      // computer's name shows only beside another's.
      const wings = clusters.filter((cluster) => cluster.id.startsWith(WING));
      const groups = clusters.filter(
        (cluster) => cluster.id.startsWith(PROJECT_GROUP) && crewed.has(cluster.id),
      );
      const home = clusters.filter((cluster) => cluster.id === HOME_COMPUTER && homeNamed);
      return [...(wings.length > 0 ? home : []), ...groups, ...wings];
    }
    const named = clusters.filter(
      (cluster) =>
        crewed.has(cluster.id) &&
        cluster.name &&
        (cluster.id !== HOME_COMPUTER || this.byProject || homeNamed),
    );
    return named.some((cluster) => cluster.id !== HOME_COMPUTER) ? named : [];
  }
  /** The hash of the picture chosen for the computer whose cluster or wing this is. */
  pictureOf(cluster: string): string | undefined {
    const id = cluster.startsWith(WING) ? cluster.slice(WING.length) : cluster;
    return this.devices.find((device) => device.id === id)?.picture;
  }
  /** The project groups that show their sun, each at its seat as it stands. */
  suns(): Array<ProjectSun & { name: string }> {
    return this.labeled()
      .filter((cluster) => cluster.id.startsWith(PROJECT_GROUP))
      .map(({ id, name, x, y }) => ({
        projectId: groupParts(id).project,
        group: id,
        name,
        x,
        y,
      }));
  }
  /**
   * The organizations with two or more groups on this page, each ring as it
   * stands: by computer and project, one on each computer that has two.
   */
  organizations(): OrganizationMark[] {
    if (!this.multiple) return [];
    return [...this.organizationSeats]
      .filter(([, seat]) => !seat.wing)
      .map(([id, seat]) => {
        const { x, y, near } = seat.glide.place();
        return {
          ...(seat.wingOf ? { beside: this.besideInWing(x, seat.wingOf) } : {}),
          id,
          // A rename draws at once: the seat takes its name on the next frame, which draws no words.
          name: this.organizationName(seat.organization ?? id) ?? seat.name,
          x,
          y,
          near,
          ring: seat.sizes.ring.x,
          reach: seat.sizes.reach.x,
          below: seat.sizes.below.x,
          projectIds: seat.members,
        };
      })
      .sort((a, b) => a.near - b.near);
  }
  /**
   * The side of a ring at `x` that looks away from its computer's middle, and
   * straight above or below it the side toward the first mate, where the room
   * between the two rings is.
   */
  private besideInWing(x: number, computer: string): 1 | -1 {
    const middle = this.organizationSeats.get(WING + computer)?.glide.place().x ?? 0;
    const off = x - middle;
    if (Math.abs(off) >= 1) return off > 0 ? 1 : -1;
    return middle > 0 ? -1 : 1;
  }
  /**
   * By computer and project, the ring each other computer's project groups
   * sit on, as it stands: none for a wing of one group, which sits in its
   * middle.
   */
  computerRings(): NonNullable<OrbitFrame["computerRings"]> {
    if (!this.multiple) return [];
    return [...this.organizationSeats.values()]
      .filter((seat) => seat.wing && seat.members.length > 1 && seat.sizes.ring.x > 0)
      .map((seat) => {
        const { x, y } = seat.glide.place();
        return { x, y, ring: seat.sizes.ring.x };
      });
  }
  /**
   * How far the scene reaches from the Firstmate's center, px, with the
   * clear air it keeps: the view fits the scene to the window's height from
   * it; the width comes from the room the panels leave (./sceneFrame.ts).
   * With project seats both come from the seating, not from where the crew
   * stand this frame, so the scene never zooms as they circle.
   */
  private sceneNeed(
    clusters: readonly ComputerCluster[],
    dt: number,
    settled: boolean,
  ): NonNullable<OrbitFrame["scene"]> {
    let halfWidth = this.seating?.halfWidth ?? 1;
    let reach = this.seating?.halfHeight ?? 1;
    if (!this.seating || this.split)
      for (const cluster of clusters) {
        if (cluster.id === HOME_COMPUTER) continue;
        halfWidth = Math.max(
          halfWidth,
          Math.abs(cluster.x) + cluster.radius + CLUSTER_LAYOUT.sideMarginPx,
        );
        reach = Math.max(reach, Math.abs(cluster.y) + cluster.radius + CLUSTER_LAYOUT.endMarginPx);
      }
    // Another seating jumps to its height at once, where the
    // width glides in the stylesheet; the seats of the wings glide themselves.
    const last = this.height;
    const off = last?.off ?? glider(0);
    if (last && last.from !== this.seating) off.x += last.reach - reach;
    settleTo(off, 0, dt, settled);
    this.height = { reach, off, from: this.seating };
    const ringed = this.seating !== null || this.split;
    return {
      halfWidth,
      halfHeight: reach + off.x,
      ...(ringed ? { ringed: true } : {}),
      ...(this.middle ? { middle: this.middle } : {}),
    };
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
          const share = this.shareOf(id, this.locals.get(id)?.model.present().length ?? 0);
          return {
            x: point.x * share + (cluster?.x ?? 0),
            y: point.y * share + (cluster?.y ?? 0),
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
    local.model.setProjectOf(this.sharedProjects);
    this.routeDependencies();
    return local;
  }
  private pendingDependencies: CenterCue[] = [];
  /** Split the board's waits onto the orbit that actually holds each crewmate. */
  override setDependencies(cues: readonly CenterCue[]): void {
    this.pendingDependencies = [...cues];
    this.routeDependencies();
  }
  /** Keep even hidden waits so inspecting either crewmate can reveal them without a board update. */
  setWaits(waits: readonly CrewedWait[]): void {
    const key = (list: readonly CrewedWait[]) =>
      list.map((wait) => `${wait.waiterId}>${wait.blockerId}`).join();
    if (key(waits) === key(this.waits)) return;
    this.waits = [...waits];
    this.bump();
  }
  /** Local orbits already draw waits within a group on one computer. A single
   * group can span computers, so sharing a group alone does not imply a local arrow. */
  private acrossLinks(crew: OrbitFrame["crew"], inspected: string | null): DependencyLink[] {
    const shown = new Map(
      crew.filter((c) => c.phase === "orbiting").map((c) => [c.id, c.computerId ?? HOME_COMPUTER]),
    );
    const ring = (group: string) => this.positions.get(group)?.cell ?? group;
    const links: DependencyLink[] = [];
    for (const [reviewer, builder] of this.reviewEdges)
      if (shown.has(reviewer) && shown.has(builder) && shown.get(reviewer) !== shown.get(builder))
        links.push({ fromId: reviewer, toId: builder, kind: "review" });
    for (const { waiterId, blockerId } of this.waits) {
      if (this.reviewEdges.get(blockerId) === waiterId) continue;
      if (this.reviewEdges.get(waiterId) === blockerId) continue;
      const from = shown.get(waiterId),
        to = shown.get(blockerId);
      if (from === undefined || to === undefined) continue;
      const sameComputer = this.computerOf(waiterId) === this.computerOf(blockerId);
      if (sameComputer && from === to) continue;
      if (
        inspected === waiterId ||
        inspected === blockerId ||
        (sameComputer && ring(from) === ring(to))
      )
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
    inspected: string | null = null,
  ): OrbitFrame {
    const dt = Math.min(Math.max(0, now - this.clock) / 1000, 0.05);
    this.clock = now;
    this.still = settled;
    // A crewmate arriving or gone can change the middle project, and with it others' groups.
    if (
      (this.grouping?.grouping === "project" || this.grouping?.grouping === "computer-project") &&
      this.present().join() !== this.rosterKey
    )
      this.regroup();
    const legacy = super.update(now, settled, rush, warp, supernova, meteors);
    const landed = settled || this.landing;
    this.landing = false;
    this.settleSeats(dt, landed);
    // A frame seats a new ring, or gives a wing its computer's new name or
    // reach, after the view has read the names, so a change to any of them
    // asks the view to read them again.
    const rings = JSON.stringify(
      [...this.organizationSeats].map(([id, { name, wing }]) => [id, name, wing]),
    );
    if (rings !== this.announcedRings) {
      this.announcedRings = rings;
      this.bump();
    }
    const clusters = this.clusters();
    this.positions = new Map(clusters.map((c) => [c.id, c]));
    // By computer and project the first mate's ring holds built-in projects'
    // crew of every computer, so each is drawn by its own computer's reach
    // while it circles with that ring.
    legacy.crew = legacy.crew.map((c) =>
      this.away(this.computerOf(c.id))
        ? { ...c, ...ACTIVITY_UNKNOWN, alpha: c.alpha * AWAY_LIGHT }
        : c,
    );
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
                    alpha: d.alpha * AWAY_LIGHT,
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
      const place = this.positions.get(computer.id);
      frame = {
        ...frame,
        crew: frame.crew.map((c) => ({
          ...c,
          computerId: computer.id,
          // The glyphs keep their size, with home's depth cue: nearer is
          // larger, shrinking only as the large fleet's galaxy arms fill and
          // back to whole as the crew web takes over, whose lights open their
          // solid at it. A project's crew take that cue again from their
          // project's place on the ring.
          size:
            glyph *
            (0.84 + 0.32 * c.depth) *
            (0.84 + 0.32 * (place?.near ?? 0.5)) *
            (c.galaxy
              ? local.model.fleet.glyphShare(c.plane ?? 0, c.galaxy.blend) +
                (1 - local.model.fleet.glyphShare(c.plane ?? 0, c.galaxy.blend)) *
                  (c.web?.blend ?? 0)
              : 1),
          alpha: c.alpha * (place?.light ?? 1),
          ...(place && place.light !== 1 ? { groupLight: place.light } : {}),
          ...(!computer.reachable
            ? {
                ...ACTIVITY_UNKNOWN,
                alpha: c.alpha * (place?.light ?? 1) * AWAY_LIGHT,
              }
            : {}),
        })),
        programs: frame.programs.map((p) => ({
          ...p,
          computerId: computer.id,
          alpha: p.alpha * (place?.light ?? 1),
        })),
        packets: computer.reachable ? frame.packets : [],
        ...(frame.web && !computer.reachable ? { web: { ...frame.web, pulses: [] } } : {}),
      };
      frames.push(frame);
    }
    if (!this.multiple) {
      this.height = null;
      if (!cueing) this.clusterCues = [];
      if (inspected !== null && this.waits.length > 0)
        legacy.links.push(...this.acrossLinks(legacy.crew, inspected));
      return legacy;
    }
    // Center (home) crew and programs draw above other groups; the others go
    // from the farthest group to the nearest, and far to near within each.
    const layerOf = ({ computerId = HOME_COMPUTER }: { computerId?: string }) =>
      computerId === HOME_COMPUTER ? 2 : (this.positions.get(computerId)?.near ?? 0.5);
    const byLayer = (
      a: { computerId?: string; depth: number },
      b: { computerId?: string; depth: number },
    ) => layerOf(a) - layerOf(b) || a.depth - b.depth;
    return {
      ...legacy,
      clustered: true,
      scene: this.sceneNeed(clusters, dt, landed),
      suns: this.suns(),
      organizations: this.organizations(),
      computerRings: this.computerRings(),
      ...(this.path ? { projectPath: { across: this.path.across.x, down: this.path.down.x } } : {}),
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
      ...(frames.some((f) => f.web)
        ? {
            web: {
              blend: Math.max(...frames.map((f) => f.web?.blend ?? 0)),
              links: frames.flatMap((f) => f.web?.links ?? []),
              pulses: frames.flatMap((f) => f.web?.pulses ?? []),
            },
          }
        : {}),
      links: [
        ...frames.flatMap((f) => f.links),
        ...this.acrossLinks(
          frames.flatMap((f) => f.crew),
          inspected,
        ),
      ],
    };
  }
}
