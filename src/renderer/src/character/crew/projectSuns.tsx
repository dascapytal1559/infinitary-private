import type { ProjectLabels } from "@shared/preferences";
import { type RefObject, useEffect, useMemo, useRef } from "react";
import { ProjectIcon } from "../../app/ProjectIcon";
import { projectFocus } from "../../app/projectFocus";
import { taskPeek } from "../../plugins/point/taskPeek";
import { HOME_GROUP, PROJECT_GROUP } from "./crewGroups";
import type { CrewColors } from "./crewmate";
import { writeStyle } from "./domWrites";
import type { ProjectSun } from "./orbitFrame";

/** A sun's glow, screen px (docs/crew-orbits.md, "Project suns"). */
const SUN_GLOW_PX = 46;
/** A sun's icon, screen px. */
const SUN_ICON_PX = 30;

/** The glow under each sun, on the far canvas; `scale` is the scene's fit, so it keeps its screen size as the sun does. */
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
    const x = cx + sun.x;
    const y = cy + sun.y;
    const glow = (colors.sunGlow ?? 0.1) * (sun.light ?? 1);
    const fill = ctx.createRadialGradient(x, y, 0, x, y, radius);
    fill.addColorStop(0, `rgba(${accent},${glow})`);
    fill.addColorStop(0.45, `rgba(${accent},${glow * 0.45})`);
    fill.addColorStop(1, `rgba(${accent},0)`);
    ctx.fillStyle = fill;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
}

/**
 * The line the project groups sit on: the ellipse around the first mate,
 * drawn faint and dashed on the far canvas, at one screen pixel wide at any
 * scene scale (docs/crew-orbits.md, "Grouping by project").
 */
export function paintProjectPath(
  ctx: CanvasRenderingContext2D,
  path: { a: number; b: number } | undefined,
  cx: number,
  cy: number,
  scale: number,
  colors: CrewColors,
): void {
  if (!path) return;
  ctx.save();
  ctx.strokeStyle = `rgba(${colors.accent.join(",")},0.22)`;
  ctx.lineWidth = 1 / scale;
  ctx.setLineDash([6 / scale, 8 / scale]);
  ctx.beginPath();
  ctx.ellipse(cx, cy, path.a, path.b, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** The theme's glow at a sun's centre. */
export const sunGlowStrength = (far: Element): number =>
  Number.parseFloat(getComputedStyle(far).getPropertyValue("--project-sun-glow")) || 0.1;

/** The groups that show a name: a project group shows its sun there instead. */
export const groupsWithNames = <Cluster extends { id: string }>(clusters: readonly Cluster[]) =>
  clusters.filter((cluster) => !cluster.id.startsWith(PROJECT_GROUP));

export const sunUnder = (target: Element) => target.closest<HTMLElement>("[data-project-sun]");

/**
 * A sun sits between its own project's far and near layers, behind the center
 * orbit: every center crewmate and any near-half crewmate sit in front of it.
 */
export const inFrontOf = <Mark extends { depth: number; computerId?: string }>(
  sun: Element | null,
  marks: readonly Mark[],
) =>
  sun
    ? marks.filter((mark) => mark.depth >= 0.5 || (mark.computerId ?? HOME_GROUP) === HOME_GROUP)
    : marks;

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

/** The pointer over a sun rests on it, unless a crewmate in front takes it. */
export function pointSun(sun: HTMLElement | null, crewmate: string | null): void {
  if (!sun) return;
  if (crewmate) taskPeek.release(sun);
  else restSun(sun);
}

/** Two names on rows closer than this, scene px, share the room between their seats. */
const NAME_ROW_PX = 40;

/**
 * The room a sun's name has, scene px: the distance across to its nearest neighbor on the same row. Two names centered
 * on their seats and held to it never cover each other; with no such neighbor, the name has no limit but its own.
 */
export function sunRoom(sun: ProjectSun, suns: readonly ProjectSun[]): number | undefined {
  const across = suns
    .filter((other) => other !== sun && Math.abs(other.y - sun.y) < NAME_ROW_PX)
    .map((other) => Math.abs(other.x - sun.x));
  return across.length ? Math.round(Math.min(...across)) : undefined;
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
          const element = elements.current.get(sun.projectId);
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
      key={sun.projectId}
      ref={(node) => {
        if (node) stage.elements.set(sun.projectId, node);
        else stage.elements.delete(sun.projectId);
      }}
      type="button"
      className="fm-project-sun"
      data-project-sun={sun.projectId}
      data-computer-cluster={`${PROJECT_GROUP}${sun.projectId}`}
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
          projectKey={keys?.[sun.projectId]}
          hash={icons?.[sun.projectId]}
          size={SUN_ICON_PX}
        />
      )}
    </button>
  ));
}
