import type { ProjectLabels } from "@shared/preferences";
import { type RefObject, useEffect, useMemo, useRef } from "react";
import { ProjectIcon } from "../../app/ProjectIcon";
import { projectFocus } from "../../app/projectFocus";
import { projectOfPeek, taskPeek } from "../../plugins/point/taskPeek";
import { PROJECT_GROUP } from "./crewGroups";
import type { CrewColors } from "./crewmate";
import { writeStyle } from "./domWrites";
import type { OrbitFrame, ProjectSun } from "./orbitFrame";
import { paintRingLine } from "./ringLine";

/** A sun's glow, screen px (docs/crew-orbits.md, "Project suns"). */
export const SUN_GLOW_PX = 46;
/** A sun's icon, and a project group's in the middle of its ring, screen px. */
export const SUN_ICON_PX = 30;

/** The glow under each lit sun, on the far canvas; `scale` is the scene's fit, so it keeps its screen size as the sun does. */
export function paintSunGlows(
  ctx: CanvasRenderingContext2D,
  suns: readonly ProjectSun[],
  cx: number,
  cy: number,
  scale: number,
  colors: CrewColors,
): void {
  const radius = SUN_GLOW_PX / scale;
  const accent = colors.accent.join(",");
  for (const sun of suns) {
    if (!sun.glow) continue;
    const x = cx + sun.x;
    const y = cy + sun.y;
    const glow = (colors.sunGlow ?? 0.1) * sun.glow;
    const fill = ctx.createRadialGradient(x, y, 0, x, y, radius);
    fill.addColorStop(0, `rgba(${accent},${glow})`);
    fill.addColorStop(0.45, `rgba(${accent},${glow * 0.45})`);
    fill.addColorStop(1, `rgba(${accent},0)`);
    ctx.fillStyle = fill;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
}

/** The ring the project groups travel, on the far canvas (docs/crew-orbits.md, "Project seats"). */
export function paintProjectPath(
  ctx: CanvasRenderingContext2D,
  path: OrbitFrame["projectPath"],
  cx: number,
  cy: number,
  scale: number,
  colors: CrewColors,
): void {
  if (path) paintRingLine(ctx, { x: cx, y: cy, ...path }, scale, colors);
}

/**
 * By computer and project, the ring each other computer's project groups
 * travel, on the far canvas, as the ring round the first mate is drawn.
 */
export function paintComputerRings(
  ctx: CanvasRenderingContext2D,
  rings: OrbitFrame["computerRings"],
  cx: number,
  cy: number,
  scale: number,
  colors: CrewColors,
): void {
  for (const { x, y, ring } of rings ?? [])
    paintRingLine(ctx, { x: cx + x, y: cy + y, across: ring, down: ring }, scale, colors);
}

/**
 * The project whose suns stand on two or more computers, by computer and
 * project, while a pointer or the keyboard rests on one of them: they are
 * joined by an arc (INF-675's Design C). Undefined otherwise.
 */
export function twinsOf(suns: readonly ProjectSun[], rested: string | null): string | undefined {
  if (rested === null) return undefined;
  return suns.filter((sun) => sun.projectId === rested).length > 1 ? rested : undefined;
}

/** A twin arc's dash and gap, screen px, and its light. */
const TWIN_DASH_PX = [4, 5];
const TWIN_ALPHA = 0.72;
/** How far a twin arc's middle lifts above the line between its ends, as a share of their distance. */
export const TWIN_LIFT = 0.22;

/**
 * The faint dashed arc from the first of `twins`' suns to each next one, on
 * the far canvas, one screen pixel wide at any scene scale, its middle
 * lifted so it bows over the crew between them.
 */
export function paintTwinArcs(
  ctx: CanvasRenderingContext2D,
  suns: readonly ProjectSun[],
  twins: string | undefined,
  cx: number,
  cy: number,
  scale: number,
  colors: CrewColors,
): void {
  if (twins === undefined) return;
  const ends = suns.filter((sun) => sun.projectId === twins);
  ctx.save();
  ctx.lineWidth = 1 / scale;
  ctx.setLineDash(TWIN_DASH_PX.map((px) => px / scale));
  for (let i = 1; i < ends.length; i++) {
    const from = ends[i - 1] as ProjectSun;
    const to = ends[i] as ProjectSun;
    const lift = Math.hypot(to.x - from.x, to.y - from.y) * TWIN_LIFT;
    const light = Math.min(from.light ?? 1, to.light ?? 1);
    ctx.strokeStyle = `rgba(${colors.accent.join(",")},${TWIN_ALPHA * light})`;
    ctx.beginPath();
    ctx.moveTo(cx + from.x, cy + from.y);
    ctx.quadraticCurveTo(
      cx + (from.x + to.x) / 2,
      cy + (from.y + to.y) / 2 - lift,
      cx + to.x,
      cy + to.y,
    );
    ctx.stroke();
  }
  ctx.restore();
}

/** The theme's glow at a sun's centre. */
export const sunGlowStrength = (far: Element): number =>
  Number.parseFloat(getComputedStyle(far).getPropertyValue("--project-sun-glow")) || 0.1;

/** The groups that show a name: a project group shows its sun there instead. */
export const groupsWithNames = <Cluster extends { id: string }>(clusters: readonly Cluster[]) =>
  clusters.filter((cluster) => !cluster.id.startsWith(PROJECT_GROUP));

export const sunUnder = (target: Element) => target.closest<HTMLElement>("[data-project-sun]");

/** A sun sits between the crew's layers: a crewmate on the near half is in front of it, one on the far half is not. */
export const inFrontOf = <Mark extends { depth: number }>(
  sun: Element | null,
  marks: readonly Mark[],
) => (sun ? marks.filter((mark) => mark.depth >= 0.5) : marks);

/**
 * Rests on a project's sun: its summary opens beside it and its crew light, as
 * resting on a task key's project part does (../../plugins/point/PeekSummary.tsx).
 */
function restSun(sun: HTMLElement): void {
  const projectId = sun.dataset.projectSun;
  const held = taskPeek.get();
  if (!projectId || (held && "anchor" in held && held.anchor === sun)) return;
  const { top, right, bottom, left } = sun.getBoundingClientRect();
  const box = { top, right, bottom, left };
  taskPeek.set({ taskId: null, projectId, anchor: sun, key: box, card: box });
}

/** The project of the sun a pointer or the keyboard rests on, or null. */
export function restedSun(): string | null {
  const held = taskPeek.get();
  return held && "anchor" in held && sunUnder(held.anchor) !== null ? projectOfPeek(held) : null;
}

/** The pointer over a sun rests on it, unless a crewmate in front takes it. */
export function pointSun(sun: HTMLElement | null, crewmate: string | null): void {
  if (!sun) return;
  if (crewmate) taskPeek.release(sun);
  else restSun(sun);
}

/**
 * Whether the pointer or the keyboard rests on a project's sun or a project
 * group's mark, or a sun's summary is open, which holds the stage still as
 * resting on a crewmate does. Focus counts only where it shows: a mouse press
 * leaves focus behind it, and Home would stand still until the next one.
 */
export function restsOnProject(stage: Element | null): boolean {
  if (!stage) return false;
  const held = taskPeek.get();
  return (
    (held !== null && "anchor" in held && sunUnder(held.anchor) !== null) ||
    stage.querySelector(
      ":is([data-project-sun], [data-organization]):is(:hover, :focus-visible)",
    ) !== null
  );
}

/** Two names on rows closer than this, scene px, share the room between their seats. */
const NAME_ROW_PX = 40;
/** Past that the room grows this many px for each px between the rows, so a name passing another as the ring turns widens steadily... */
const NAME_ROOM_GROWS = 8;
/** ...until no name at the smallest scene is this wide, and the room has no bound. */
const NAME_ROOM_MAX_PX = 600;

/**
 * The room a sun's name has, scene px: the distance across to its nearest neighbor on the same row. Two names centered
 * on their seats and held to it never cover each other; with no such neighbor, the name has no limit but its own.
 */
export function sunRoom(sun: ProjectSun, suns: readonly ProjectSun[]): number | undefined {
  const room = Math.min(
    ...suns
      .filter((other) => other !== sun)
      .map(
        (other) =>
          Math.abs(other.x - sun.x) +
          NAME_ROOM_GROWS * Math.max(0, Math.abs(other.y - sun.y) - NAME_ROW_PX),
      ),
  );
  return room < NAME_ROOM_MAX_PX ? Math.round(room) : undefined;
}

/** A sun on its seat, counter-scaled like every label. */
function sunTransform(sun: { x: number; y: number }, extent: number): string {
  const px = (value: number) => `${Math.round(value * 10) / 10}px`;
  return `translate(${px(extent / 2 + sun.x)}, ${px(extent / 2 + sun.y)}) translate(-50%, -50%) scale(calc(1 / var(--crew-fit-scale)))`;
}

/** The suns' elements, which each frame places, and the focus taken from one. */
export function useProjectSuns(wrapRef: RefObject<HTMLElement | null>) {
  const elements = useRef(new Map<string, HTMLButtonElement>());
  // A project brought to the middle by its sun loses that sun, so Esc on the
  // stage is what gives the focus back.
  const picked = useRef(false);
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const release = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !picked.current) return;
      picked.current = false;
      if (projectFocus.state().focus === null) return;
      event.preventDefault();
      projectFocus.pick(null);
    };
    wrap.addEventListener("keydown", release);
    return () => wrap.removeEventListener("keydown", release);
  }, [wrapRef]);
  return useMemo(
    () => ({
      elements: elements.current,
      place(suns: readonly ProjectSun[], extent: number): void {
        for (const sun of suns) {
          const element = elements.current.get(sun.group ?? sun.projectId);
          if (!element) continue;
          writeStyle(element, "transform", sunTransform(sun, extent));
          writeStyle(element, "opacity", String(sun.light ?? 1));
          const room = sunRoom(sun, suns);
          writeStyle(element, "--sun-room", room === undefined ? "" : String(room));
        }
      },
      pick(projectId: string): void {
        picked.current = true;
        // The project moves to the middle and its button goes with its group,
        // so the stage takes the keyboard.
        wrapRef.current?.focus({ preventScroll: true });
        projectFocus.pick(projectId);
      },
    }),
    [wrapRef],
  );
}

export function ProjectSuns({
  suns,
  stage,
  extent,
  interactive,
  icons,
  keys,
  labels,
}: {
  suns: ReadonlyArray<ProjectSun & { name: string }>;
  stage: ReturnType<typeof useProjectSuns>;
  extent: number;
  interactive: boolean;
  icons: Readonly<Record<string, string | undefined>> | undefined;
  keys: Readonly<Record<string, string>> | undefined;
  labels: ProjectLabels | undefined;
}) {
  return suns.map((sun) => (
    <button
      key={sun.group ?? sun.projectId}
      ref={(node) => {
        if (node) stage.elements.set(sun.group ?? sun.projectId, node);
        else stage.elements.delete(sun.group ?? sun.projectId);
      }}
      type="button"
      className="fm-project-sun"
      data-project-sun={sun.projectId}
      data-computer-cluster={sun.group ?? `${PROJECT_GROUP}${sun.projectId}`}
      aria-label={sun.name}
      tabIndex={interactive ? 0 : -1}
      style={{
        transform: sunTransform(sun, extent),
        pointerEvents: interactive ? "auto" : "none",
      }}
      onFocus={(event) => restSun(event.currentTarget)}
      onBlur={(event) => taskPeek.release(event.currentTarget)}
      onClick={(event) => {
        taskPeek.release(event.currentTarget);
        stage.pick(sun.projectId);
      }}
    >
      {labels === "names" ? (
        <span className="fm-project-sun-name">{sun.name}</span>
      ) : (
        <ProjectIcon
          name={sun.name}
          letters={keys?.[sun.projectId]}
          hash={icons?.[sun.projectId]}
          size={SUN_ICON_PX}
        />
      )}
    </button>
  ));
}
