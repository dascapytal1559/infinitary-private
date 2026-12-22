import type { CrewSpotlight } from "@shared/preferences";
import type { OrbitFrame } from "./orbit";
import type { CrewmateFrame } from "./orbitFrame";

/**
 * The project focus on the stage (docs/project-focus.md, docs/crew-orbits.md
 * "Focus"): while the window is focused on a project, a pointer or the
 * keyboard rests on a project's pill, or a crewmate's summary is open,
 * crewmates of every other project drop
 * to `OUT_OF_FOCUS_LIGHT` of their light, their model names with them. They
 * keep their slot, speed, colour and solid; nothing is hidden and nothing
 * moves for it. The change eases over the surface move (`--dur-med`) and
 * back when focus clears; zero duration (reduced motion) is a cut.
 *
 * The look's spotlight (docs/crew-orbits.md, "Spotlight") dims the same way
 * every crewmate outside it, whatever the focus; a crewmate it keeps follows
 * the focus as before.
 */

/** The light a crewmate of another project keeps: the captain's staged level on INF-1091. */
export const OUT_OF_FOCUS_LIGHT = 0.25;

export type FocusLightInput = {
  /** The project in light, or a computer while a grouped summary is open; null lights every crewmate. */
  project: string | null;
  projectOf: (taskId: string) => string | undefined;
  /** `project` names a computer, so no project's sun is out of its light. */
  computers?: boolean;
  /** The projects of the organization rested on: they alone stay lit, whatever `project` says. */
  among?: ReadonlySet<string>;
  /** Which crew the look keeps lit; missing lights everyone. */
  spotlight?: CrewSpotlight;
};

/** Each crewmate's light as it eases, by task id. */
export type FocusLightState = Map<string, number>;

/**
 * The light while the summary of `rested` is open: its project on every
 * computer, in place of the window's own light. A crewmate (or program) whose
 * project the board does not name changes nothing, nor does no summary.
 * While the crew are grouped by project, its project is already its group,
 * so `computerOf` names what lights instead: its computer's crew across
 * every group (the captain's answer on INF-6955). The lit key is then a
 * computer, and each crewmate's key is its computer.
 */
export function restedLight(
  input: FocusLightInput,
  rested: string | null,
  computerOf?: (taskId: string) => string,
): FocusLightInput {
  if (rested === null) return input;
  if (computerOf)
    return {
      project: computerOf(rested),
      projectOf: computerOf,
      computers: true,
      ...(input.spotlight ? { spotlight: input.spotlight } : {}),
    };
  const project = input.projectOf(rested);
  return project === undefined || project === input.project ? input : { ...input, project };
}

/** The light a crewmate is headed for: full in the lit project, or with no project known. */
export function lightTarget(input: FocusLightInput, taskId: string): number {
  if (input.among) return input.among.has(input.projectOf(taskId) ?? "") ? 1 : OUT_OF_FOCUS_LIGHT;
  if (input.project === null) return 1;
  const project = input.projectOf(taskId);
  return project === undefined || project === input.project ? 1 : OUT_OF_FOCUS_LIGHT;
}

/**
 * Whether the spotlight keeps `crewmate` lit: one at work for working, and for
 * needs-you one wearing the waiting-on-you beacon (the Tasks panel's Waiting
 * on you), which eases out with the beacon once the wait ends.
 */
export function inSpotlight(
  spotlight: CrewSpotlight | undefined,
  crewmate: Pick<CrewmateFrame, "status" | "captain">,
): boolean {
  if (spotlight === "working") return crewmate.status === "working";
  if (spotlight === "needs-you") return (crewmate.captain ?? 0) > 0;
  return true;
}

/**
 * The frame with each crewmate's alpha times its light, the light moved
 * toward its target by `elapsedMs` of a `durationMs` move. A crewmate gone
 * from the frame lets its light go.
 */
export function lightFrame(
  frame: OrbitFrame,
  input: FocusLightInput,
  state: FocusLightState,
  elapsedMs: number,
  durationMs: number,
): OrbitFrame {
  const present = new Set<string>();
  let changed = false;
  const step = durationMs <= 0 ? 1 : Math.min(1, Math.max(0, elapsedMs) / durationMs);
  // `span` is the whole move's distance, so every value crosses it in one `durationMs`.
  const ease = (key: string, target: number, span = 1 - OUT_OF_FOCUS_LIGHT): number => {
    present.add(key);
    const was = state.get(key) ?? target;
    const light =
      Math.abs(target - was) <= step * span ? target : was + Math.sign(target - was) * step * span;
    state.set(key, light);
    return light;
  };
  const crew = frame.crew.map((cm) => {
    const target = inSpotlight(input.spotlight, cm)
      ? lightTarget(input, cm.id)
      : OUT_OF_FOCUS_LIGHT;
    const light = ease(cm.id, target);
    if (light === 1) return cm;
    changed = true;
    return { ...cm, alpha: cm.alpha * light };
  });
  const projectsOut = (ids: readonly string[]): boolean => {
    const { among, project } = input;
    if (among) return !ids.some((id) => among.has(id));
    return !input.computers && project !== null && !ids.includes(project);
  };
  const projectLit = (id: string): boolean =>
    input.among ? input.among.has(id) : !input.computers && input.project === id;
  const suns = frame.suns?.map((sun) => {
    const out = projectsOut([sun.projectId]);
    // A project id never collides with a task id's key; by computer and
    // project a project has a sun on each computer, each with its own light.
    const key = sun.group ?? sun.projectId;
    const light = ease(`sun:${key}`, out ? OUT_OF_FOCUS_LIGHT : 1);
    const glow = ease(`glow:${key}`, projectLit(sun.projectId) ? 1 : 0, 1);
    if (light === 1 && glow === 0) return sun;
    changed = true;
    return { ...sun, ...(light === 1 ? {} : { light }), ...(glow === 0 ? {} : { glow }) };
  });
  const organizations = frame.organizations?.map((mark) => {
    const light = ease(
      `organization:${mark.id}`,
      projectsOut(mark.projectIds) ? OUT_OF_FOCUS_LIGHT : 1,
    );
    if (light === 1) return mark;
    changed = true;
    return { ...mark, light };
  });
  for (const id of state.keys()) if (!present.has(id)) state.delete(id);
  return changed
    ? { ...frame, crew, ...(suns ? { suns } : {}), ...(organizations ? { organizations } : {}) }
    : frame;
}
