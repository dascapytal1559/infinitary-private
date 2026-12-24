// The crew orbit's contract with whoever drives and draws it: the states a
// crewmate is commanded into and the plain snapshot the model (./orbit.ts)
// hands the painter (./crewmate.ts) each frame.

import type { Slot } from "@shared/modelSlots";
import type { WebLinkFrame, WebPulse } from "./crewWeb";
import type { DustMote } from "./largeFleet";
import type { OrbitPath } from "./orbitPaths";

export type OrbitProjection = (
  point: { x: number; y: number; depth: number },
  radius: number,
) => { x: number; y: number; depth: number };

export type CrewStatus = "working" | "idle";
/**
 * The background wait its working is, when it is one: the host's checks
 * watch, or local work it left running (posture reason `job`). Either rests
 * banked inside the wait ring; only the wires' color tells them apart.
 * A batch replaces the dashes with paired arcs, turning only during a run.
 */
export type CrewWait = "checks" | "job" | "batch" | "batch-running" | null;
export type CrewPhase = "spawning" | "orbiting" | "leaving";
export type LeaveMode = "home" | "away";
export type PacketDirection = "report" | "steer";

export type Cue =
  | { kind: "sendoff"; dx: number; dy: number; strength: number }
  | { kind: "receive" };

export type CrewmateFrame = {
  id: string;
  /** Present for the adaptive formation; stable through arrivals/departures. */
  plane?: number;
  status: CrewStatus;
  phase: CrewPhase;
  leaveMode: LeaveMode | null;
  /** Px from the Firstmate's center, screen axes (y down). */
  x: number;
  y: number;
  /**
   * Where it stands on its orbit, rad; it falls as the crew travel. Its seat's
   * turn, also while it is drawn off its orbit (a circle, a fixed star, a warp).
   * Absent on a figure drawn on no orbit.
   */
  angle?: number;
  /** 0 = far leg (behind the Firstmate), 1 = near leg (in front). */
  depth: number;
  /** Glyph size in px, depth and crowding applied. */
  size: number;
  alpha: number;
  /** 0 = a point, 1 = the whole solid. */
  unfold: number;
  /** 0..1 brightness of the travelling spark while spawning. */
  spark: number;
  /** Ghost positions trailing the spark, nearest first. */
  trail: Array<{ x: number; y: number }>;
  /**
   * The arc it just swept along its own orbit during the black hole's rush
   * (./rush.ts), from the crewmate backwards; absent at its normal pace.
   */
  streak?: Array<{ x: number; y: number }>;
  /** 0..1 eased working blend. */
  work: number;
  /**
   * 0..1 eased blend of a background wait (INF-676, INF-1777): working that
   * rests banked - idle strength and pace - inside the dashed wait ring.
   * Absent when it is not waiting.
   */
  wait?: number;
  /**
   * 0..1 eased share of that wait that is local work (posture `job`): its
   * wires stay ember; a wait on checks turns them ice cyan. Absent at zero.
   */
  job?: number;
  /**
   * Where the wait ring's travelling arc starts, radians; absent on a
   * settled (reduced-motion) frame, which draws the ring whole and still.
   */
  waitArc?: number;
  /** The batch gate replaces the dashed ring; only an active batch turns. */
  batch?: true;
  batchTurn?: number;
  /**
   * 0..1 eased blend of waiting on the captain (INF-1543, the captain's
   * direction A): the Tasks row's Waiting on you ring, round the solid,
   * breathing. Absent when it is not waiting.
   */
  captain?: number;
  /**
   * Where the beacon's breath is, 0 faintest .. 1 brightest; absent on a
   * settled (reduced-motion) frame, which draws the ring whole and still.
   */
  captainBreath?: number;
  /** Own rotation, radians. */
  spin: number;
  /** 0..1 jitter strength of a nudge. */
  nudge: number;
  /** 0..1 brightening after a steer lands. */
  flash: number;
  /** Token-flicker strength (0 = none): a completed request's usage, wavering out (../flicker). */
  flicker: number;
  /** The slot the crewmate is served on, which picks its solid (./crewmate.ts); absent when unknown. */
  tier?: Slot;
  seed: number;
  /**
   * 0..1 eased blend of a fixed star (./fixedStars.ts): its task is listed
   * under Pinned, so it holds a place in the sky and wears the glint.
   * Absent when it is not pinned.
   */
  star?: number;
  /** The glint's twinkle, -0.5..0.5; absent on a settled frame, which holds it steady. */
  twinkle?: number;
  /** How far its formation has come into the large fleet's galaxy, and the seats on its arm; absent outside it. */
  galaxy?: { blend: number; seats: number };
  /**
   * The light its project's place on the ring round the first mate leaves it,
   * already in `alpha`; absent off that ring. Its name leaves it out, so the
   * names of the farthest project stay readable.
   */
  groupLight?: number;
  /**
   * How far its formation has come into the massive fleet's crew web
   * (./crewWeb.ts), and the light a link wiring up has left on it; absent
   * outside it. Past the threshold the painter draws a point of light.
   */
  web?: { blend: number; flash: number };
  /** Present only in a multi-computer scene. */
  computerId?: string;
  /** Last-known remote appearance is not evidence of current activity. */
  activityUnknown?: boolean;
};

export type PacketFrame = {
  direction: PacketDirection;
  x: number;
  y: number;
  /** 0..1 progress along the line. */
  t: number;
  alpha: number;
};

/** An arrow from a waiting crewmate or a reviewer to the crewmate it waits on or reviews. */
export type DependencyLink = { fromId: string; toId: string; kind: "wait" | "review" };

/**
 * A task with parts (./constellation.ts): the program's mark on the first
 * orbit, a node for every running part whose crewmate is drawn there as it
 * circles the mark, the faint rings they circle on, and the gem round the
 * mark. A finished or unstarted part draws nothing (INF-1037). Px from the
 * Firstmate's center, like a crewmate.
 */
export type ProgramFrame = {
  id: string;
  x: number;
  y: number;
  depth: number;
  alpha: number;
  /** 0..1: a result has just landed on the mark. */
  lit: number;
  /** 0..1: the share of its parts finished, as the gem's wires; 0 draws the plain ring. */
  gem: number;
  /** The gem's turn, radians. */
  spin: number;
  /** Each running part, where its crewmate is drawn. */
  nodes: Array<{ id: string; x: number; y: number }>;
  /** Each ring the parts circle on, as a closed line; `near` runs from 0 at its far end to 1 at its near one. */
  rings: Array<Array<{ x: number; y: number; near: number }>>;
  /** Present only in a multi-group scene. */
  computerId?: string;
};

export type OrbitFrame = {
  /** Multi-computer fitted scene; absent on the unchanged single-computer path. */
  clustered?: boolean;
  /**
   * How far that scene reaches from the Firstmate's center, px, clear air
   * included; the view fits the scene to the window's height from it, and
   * the width to the room the panels leave (./sceneFrame.ts). `turning` says
   * its groups travel a ring, and both count that ring's whole turn.
   * `middle`, with two computers on the stage, is the middle of what the two
   * draw, px right of the Firstmate's center: the scene reaches `halfWidth`
   * on its far side and keeps that middle at the room's middle.
   */
  scene?: { halfWidth: number; halfHeight: number; turning?: true; middle?: number };
  crew: CrewmateFrame[];
  /**
   * The occupied orbits: one for each plane a crewmate that is not leaving
   * travels or is headed for, at the radius it settles at. Empty with nobody out.
   */
  orbits: OrbitPath[];
  packets: PacketFrame[];
  formation: "ring" | "planes";
  planeBlend: number;
  ringRadius: number;
  ringTilt: number;
  /** The crew's travel speed this frame, times normal: above 1 only during the black hole's rush. */
  travel: number;
  /** Crewmates on the ring or on their way to it. */
  count: number;
  working: number;
  idle: number;
  /** An arrow for every wait and review on this orbit, circling or on a slot. Empty when there are none. */
  links: DependencyLink[];
  /** Every task with parts on this orbit, its parts circling its mark. Empty when there are none. */
  programs: ProgramFrame[];
  /** The hairline joining the fixed stars, neighbour to neighbour; absent when there are none. */
  starJoins?: StarJoin[];
  /** The large fleet's galaxy: how far it has come, and its star dust; absent outside it. */
  galaxy?: { blend: number; dust: DustMote[] };
  /** The projects at the middle of their crew's groups, while grouping by project. */
  suns?: ProjectSun[];
  /** The organizations drawn as one group, while grouping by project. */
  organizations?: OrganizationMark[];
  /**
   * The ring the project groups travel, round the Firstmate's center on the
   * crew's plane: its radius across and up and down the screen, px
   * (./projectSeats.ts `onSeating`); absent with no group seated on it.
   */
  projectPath?: { across: number; down: number };
  /**
   * By computer and project, the ring each other computer's project groups
   * travel round its middle on the crew's plane, px from the Firstmate's
   * center; absent with none (docs/crew-orbits.md, "By computer and project").
   */
  computerRings?: Array<{ x: number; y: number; ring: number }>;
  /** The project whose suns on two or more computers are joined by an arc while it is in light. */
  twins?: string;
  /** The massive fleet's crew web: how far it has come, its links and their pulses; absent outside it. */
  web?: { blend: number; links: WebLinkFrame[]; pulses: WebPulse[] };
};

/**
 * A project drawn at its group's seat (docs/crew-orbits.md, "Project suns"):
 * `x` and `y` from the Firstmate's center, px, the project focus's light,
 * absent while full, and its glow, 0 to 1 as it eases in while its project is
 * lit, absent while none. `group` is the group it marks, which
 * `ComputerOrbits.suns` always gives, since by computer and project a project
 * has one on each computer; a frame built without the stage, such as a
 * test's, may leave it out.
 */
export type ProjectSun = {
  projectId: string;
  group?: string;
  x: number;
  y: number;
  light?: number;
  glow?: number;
};

/**
 * A project group whose projects' crews share one seat (docs/crew-orbits.md,
 * "Project groups"): its middle from the Firstmate's center, how near the
 * viewer that is (0..1), the radius of the tilted ring the crews' centers
 * travel, how far the whole reaches along its plane and how far straight down
 * the screen, px, and the projects drawn on it. `light` is the project focus's, absent while full.
 */
export type OrganizationMark = {
  id: string;
  name: string;
  x: number;
  y: number;
  near: number;
  ring: number;
  reach: number;
  below: number;
  projectIds: readonly string[];
  light?: number;
  /**
   * In a computer's wing, the side a name too wide for the ring stands on, 1
   * right and -1 left: under it, it would cover the computer's name.
   */
  beside?: 1 | -1;
};

/** One stretch of the hairline between two fixed stars (./fixedStars.ts). */
export type StarJoin = { fromId: string; toId: string };
