import type { CrewGrouping } from "@shared/preferences";
import type { ProjectOrganization } from "@shared/projectOrganizations";

/**
 * Grouping the crew animation (docs/crew-orbits.md, "Grouping the crew"; the
 * captain's answers on INF-6955 and INF-14053): which group each crewmate
 * sits in while Appearance groups the crew by project or not at all. Pure,
 * so the desktop's stage and the phone's scene, which replays this rule's
 * own readings (scripts/generate-phone-scene.ts), read one rule.
 *
 * - A crewmate whose computer is away (out of reach, updating, connecting
 *   or removed) stays in that computer's frozen group, by project and with no
 *   grouping.
 * - With no grouping, every other crewmate sits on the first mate's ring.
 * - By project, the built-in projects, Scratch and the app's own workspace,
 *   always sit with the first mate.
 * - So does the middle project: the only project of the person's own with
 *   crew, else the focused one, else none.
 * - Every other crewmate sits in its project's group.
 * - A crewmate whose project nothing names yet keeps its computer's group.
 *   The stage names a starting crewmate's project from its start's change,
 *   ahead of its board row; an older core's change names none.
 *
 * By computer and project (the captain's Design C on INF-675), the same, but
 * a crewmate on another computer sits in that computer's group for its
 * project (`projectGroupOn`), and no project sits with the first mate but the
 * built-in ones: each computer's projects keep their own suns. Whether a
 * computer is away changes nobody's group there, so going offline moves
 * nothing on Home: its wing already keeps its crew apart.
 */

/** The first mate's own ring, as the stage names it. */
export const HOME_GROUP = "home";
/** A project group's id is this, then the project's id: never a computer's id. */
export const PROJECT_GROUP = "project:";

/**
 * By computer and project, a project's group on a computer other than the
 * first mate's: the project and the computer as one JSON pair after
 * `PROJECT_GROUP`, so no project's or computer's id can make one id read as
 * another. The first mate's computer's groups keep the plain project id.
 */
export function projectGroupOn(project: string, computer: string): string {
  return computer === HOME_GROUP
    ? PROJECT_GROUP + project
    : PROJECT_GROUP + JSON.stringify([project, computer]);
}

/** The project and computer of a project group's id (`projectGroupOn`); the first mate's computer for a plain one. */
export function groupParts(id: string): { project: string; computer: string } {
  const rest = id.slice(PROJECT_GROUP.length);
  if (rest.startsWith("[")) {
    try {
      const pair: unknown = JSON.parse(rest);
      if (
        Array.isArray(pair) &&
        pair.length === 2 &&
        typeof pair[0] === "string" &&
        typeof pair[1] === "string"
      )
        return { project: pair[0], computer: pair[1] };
    } catch {
      // A project id that only starts like a pair is a plain one.
    }
  }
  return { project: rest, computer: HOME_GROUP };
}

export type GroupProject = {
  id: string;
  name: string;
  /** Scratch (no repository) or the app's own workspace (a `personal` repository). */
  builtIn: boolean;
  /** The organization it belongs to where it lives; absent for a person's own project. */
  organization?: ProjectOrganization;
};

export type CrewGroupingInput = {
  grouping: CrewGrouping;
  /** The board's projects, in its order. */
  projects: readonly GroupProject[];
  projectOf: (taskId: string) => string | undefined;
  /** The project the window or phone is focused on; null is All projects. */
  focus: string | null;
};

/** A crewmate on the stage: the computer it runs on, and whether that computer is away. */
export type GroupCrew = { id: string; computer: string; away: boolean };

/** What grouping by project, by computer and project, or not at all, settled for one roster. */
export type GroupPlan = {
  /** Every crewmate in reach on the first mate's ring (`none`), or each by its project. */
  none: boolean;
  /** By computer and project: each computer's crew in its own project groups. */
  split?: true;
  /** The project that orbits the first mate at full size, or none. */
  middle: string | null;
  /** The project groups that hold crew, in the board's order, then the computers' order of arrival. */
  groups: Array<{ id: string; name: string }>;
};

/**
 * The seat a project's group takes. Projects of one organization name the same
 * one, and the first of them to have crew takes it, so a second joins it there
 * instead of taking a seat of its own.
 */
export function unitOf(project: Pick<GroupProject, "id" | "organization">): string {
  return project.organization
    ? `organization:${project.organization.id}`
    : PROJECT_GROUP + project.id;
}

/** Whether a project from the board is one of the built-in ones. */
export function builtInProject(project: { repo: { kind?: string } | null }): boolean {
  return project.repo === null || project.repo.kind === "personal";
}

/**
 * The plan for this roster, or null for grouping by computer: the choice is
 * by computer, or by project while the board names no projects yet (an older
 * home, or before the first board arrives). No grouping needs no board.
 */
export function groupPlanOf(
  input: CrewGroupingInput | null,
  crew: readonly GroupCrew[],
): GroupPlan | null {
  if (input?.grouping === "none") return { none: true, middle: null, groups: [] };
  if (input?.grouping === "computer-project" && input.projects.length > 0)
    return splitPlanOf(input, crew);
  if (input?.grouping !== "project" || input.projects.length === 0) return null;
  const byId = new Map(input.projects.map((project) => [project.id, project]));
  const placed = crew.filter((cm) => !cm.away);
  const own = new Set<string>();
  for (const cm of placed) {
    const project = byId.get(input.projectOf(cm.id) ?? "");
    if (project && !project.builtIn) own.add(project.id);
  }
  const focused = input.focus === null ? undefined : byId.get(input.focus);
  const middle =
    own.size === 1 ? ([...own][0] ?? null) : focused && !focused.builtIn ? focused.id : null;
  return {
    none: false,
    middle,
    groups: input.projects
      .filter((project) => own.has(project.id) && project.id !== middle)
      .map((project) => ({ id: PROJECT_GROUP + project.id, name: project.name })),
  };
}

/**
 * By computer and project: a group for each project of the person's own on
 * each computer with its crew, in reach or not, the first mate's computer's
 * first, then the others in the order their crew appear in `crew`. No middle.
 */
function splitPlanOf(input: CrewGroupingInput, crew: readonly GroupCrew[]): GroupPlan {
  const byId = new Map(input.projects.map((project) => [project.id, project]));
  const computers = [HOME_GROUP];
  const held = new Set<string>();
  for (const cm of crew) {
    const project = byId.get(input.projectOf(cm.id) ?? "");
    if (!project || project.builtIn) continue;
    if (!computers.includes(cm.computer)) computers.push(cm.computer);
    held.add(projectGroupOn(project.id, cm.computer));
  }
  return {
    none: false,
    split: true,
    middle: null,
    groups: input.projects.flatMap((project) =>
      computers
        .map((computer) => projectGroupOn(project.id, computer))
        .filter((id) => held.has(id))
        .map((id) => ({ id, name: project.name })),
    ),
  };
}

/** The group a crewmate sits in under `plan`; by project, a project the board does not name keeps its computer. */
export function groupOf(plan: GroupPlan, input: CrewGroupingInput, cm: GroupCrew): string {
  if (cm.away && !plan.split) return cm.computer;
  if (plan.none) return HOME_GROUP;
  const projectId = input.projectOf(cm.id);
  const project = input.projects.find((p) => p.id === projectId);
  if (!project) return cm.computer;
  if (project.builtIn || project.id === plan.middle) return HOME_GROUP;
  return plan.split ? projectGroupOn(project.id, cm.computer) : PROJECT_GROUP + project.id;
}
