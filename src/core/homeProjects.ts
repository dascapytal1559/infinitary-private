import type { FmEvent } from "@shared/events";
import { saidLine } from "@shared/i18n/said";
import type { KnowledgeService } from "./knowledge/knowledgeService";
import type { CrewSupervisor } from "./orchestrator/crewSupervisor";
import type { FirstmateAgent } from "./orchestrator/firstmateAgent";
import { TeamQueueLeft } from "./orchestrator/teamQueueLeft";
import type { MediaProbe } from "./pi/cardImages";
import type { TaskService } from "./tasks/taskService";
import { ProjectChanges } from "./workspace/projectChanges";
import { ProjectContributions } from "./workspace/projectContributions";
import { ProjectGroups } from "./workspace/projectGroups";
import { ProjectIcons } from "./workspace/projectIcons";
import { ProjectOrganizations } from "./workspace/projectOrganizations";
import { ProjectSetups } from "./workspace/projectSetups";
import type { RepoRegistry } from "./workspace/repoRegistry";
import { moveImpact } from "./workspace/repositoryMove";

/** Home wiring for project cards and fork routing; each existing owner retains its writes. */
export function startHomeProjects({
  repos,
  tasks,
  devices,
  forgeFor,
  supervisor,
  broadcastEvent,
  notify,
  automationsAbout,
  fileRulesOf,
  probe,
  groupedByProject,
  knowledge,
  store,
  signedInAs,
  runbooksOf,
  runbooksIn,
  panelsOf,
  panelsIn,
}: {
  repos: RepoRegistry;
  tasks: TaskService;
  devices: ConstructorParameters<typeof ProjectSetups>[0]["devices"];
  forgeFor: ConstructorParameters<typeof ProjectContributions>[0]["forgeFor"] &
    ConstructorParameters<typeof TeamQueueLeft>[0]["forgeFor"];
  supervisor: Pick<CrewSupervisor, "cards" | "hostOps">;
  broadcastEvent: (event: FmEvent) => void;
  notify: (notice: Parameters<FirstmateAgent["notifyOp"]>[0]) => void;
  /** How many automations are about a project, for a move card (INF-5005). */
  automationsAbout: (projectId: string) => number;
  /** How many rules a repository's own files declare, which move with it. */
  fileRulesOf: (repoId: string) => number;
  /** The host's decoder, which draws a chosen icon (`HostCapabilities.mediaProbe`). */
  probe: MediaProbe | undefined;
  /** Whether Settings groups the crew by project. */
  groupedByProject: () => boolean;
  /** The rules kept for project groups, and whoever reads them again when a group changes. */
  knowledge: Pick<KnowledgeService, "directions" | "readersChanged" | "onChange">;
  /** Where what the person answered about each project an organization brought in is kept. */
  store: ConstructorParameters<typeof ProjectGroups>[0]["store"];
  signedInAs: ConstructorParameters<typeof ProjectOrganizations>[0]["signedInAs"];
  /** How many runbooks a repository's own folder brings, which arrive off where it moves. */
  runbooksOf?: (repoId: string) => number;
  /** How many runbooks a folder about to be added brings, for its setup card. */
  runbooksIn?: (path: string) => Promise<number>;
  /** How many panels a repository's own folder brings, which arrive off where it moves. */
  panelsOf?: (repoId: string) => number;
  /** How many panels a folder about to be added brings, for its setup card. */
  panelsIn?: (path: string) => Promise<number>;
}) {
  const projectContributions = new ProjectContributions({
    repos,
    tasks,
    broadcastEvent,
    forgeFor,
    hasWorkingCopy: (repoId) =>
      tasks
        .listLive()
        .some(
          (record) =>
            record.repoId === repoId &&
            (Boolean(record.worktreeDir) || record.activity === "starting"),
        ),
    raise: (card) => supervisor.cards.hostCards.raiseHostCard(card),
    withdraw: (id, reason) => supervisor.cards.hostCards.withdrawHostCard(id, reason),
    note: (text, outcome) => {
      const line = typeof text === "string" ? { text } : saidLine(text);
      broadcastEvent({ type: "firstmate_note", ...line });
      notify({ facts: { kind: "project-change", outcome, title: line.text } });
    },
  });
  const projectOrganizations = new ProjectOrganizations({
    projects: tasks.projects,
    repos,
    signedInAs,
  });
  const groupsChanged = () => {
    tasks.invalidatePresentation("projects");
    knowledge.readersChanged();
  };
  const projectGroups = new ProjectGroups({
    projects: tasks.projects,
    repos,
    store,
    organizationOf: (projectId) => projectOrganizations.of(projectId),
    organizationOfRepository: (repoId) => projectOrganizations.ofRepository(repoId),
    rules: () => knowledge.directions.keptForGroups(),
    changed: groupsChanged,
    card: (id) => supervisor.cards.get(id),
    raise: (card) => supervisor.cards.hostCards.raiseHostCard(card),
    withdraw: (id, reason) => supervisor.cards.hostCards.withdrawHostCard(id, reason),
    note: (fact, outcome) => {
      const line = saidLine(fact);
      broadcastEvent({ type: "firstmate_note", ...line });
      notify({ facts: { kind: "project-change", outcome, title: line.text } });
    },
  });
  knowledge.onChange(() => projectGroups.reconcile());
  repos.onProjects(() =>
    // The write that says so may still be inside its transaction.
    queueMicrotask(() => {
      projectGroups.reconcile();
      // A repository that moved reads its new project's rules, whether or not a group changed.
      knowledge.readersChanged();
    }),
  );
  const projectSetups = new ProjectSetups({
    repos,
    devices,
    raiseCard: (card) => supervisor.cards.hostCards.raiseHostCard(card),
    tell: (facts) => notify({ facts }),
    broadcast: (event) => broadcastEvent(event),
    ...(runbooksIn ? { runbooksIn } : {}),
    ...(panelsIn ? { panelsIn } : {}),
  });
  supervisor.hostOps.setProjectSetup({
    add: (offer, answers) => {
      void projectSetups.add(offer, answers).catch((error: unknown) => {
        broadcastEvent({
          type: "firstmate_note",
          text: `Could not add the project: ${error instanceof Error ? error.message : String(error)}`,
        });
      });
    },
    decline: (offer) => projectSetups.decline(offer),
  });
  const projectChanges = new ProjectChanges({
    repos,
    devices,
    joining: (move) =>
      moveImpact(move, {
        tasksJoining: (joining) => tasks.tasksJoining(joining),
        automationsAbout,
        fileRulesOf,
        ...(runbooksOf ? { runbooksOf } : {}),
        ...(panelsOf ? { panelsOf } : {}),
        rulesMoved: (moving) => projectGroups.previewMove(moving),
      }),
    raiseCard: (card) => supervisor.cards.hostCards.raiseHostCard(card),
    tell: (facts) => notify({ facts }),
  });
  // A project that still carries the team queue's files is looked at once,
  // at start or after a merge in it, and offered their removal (docs/forge.md,
  // "A project that still carries the team queue's files").
  const teamQueueLeft = new TeamQueueLeft({
    repos,
    forgeFor,
    tell: (facts) => notify({ facts }),
    withdrawCard: (id, reason) => supervisor.cards.hostCards.withdrawHostCard(id, reason),
  });
  const projectIcons = new ProjectIcons({
    projects: tasks.projects,
    repos,
    probe,
    changed: () => tasks.invalidatePresentation("projects"),
    shown: groupedByProject,
    tell: (facts) => notify({ facts }),
  });
  supervisor.hostOps.setProjectChange({
    apply: (arg) => {
      if (ProjectContributions.ownsOffer(arg)) void projectContributions.answer(arg);
      else if (arg && ProjectGroups.ownsOffer(arg)) projectGroups.answer(arg, true);
      else void projectChanges.apply(arg);
    },
    decline: (arg) => {
      if (ProjectContributions.ownsOffer(arg)) projectContributions.decline(arg);
      else if (arg && ProjectGroups.ownsOffer(arg)) projectGroups.answer(arg, false);
      else projectChanges.decline(arg);
    },
    inspect: (repoId) => projectChanges.inspect(repoId),
  });
  tasks.onChange((change) => {
    // A new project's first crewmate is when its sun first shows.
    if (change.events.some((event) => event.kind === "dispatched")) {
      projectIcons.ask();
    }
    for (const event of change.events) {
      if (event.kind !== "merged" && event.kind !== "landed") continue;
      const repoId = tasks.get(event.taskId)?.repoId;
      if (repoId) void teamQueueLeft.look(repoId);
    }
  });
  return {
    projectContributions,
    projectSetups,
    projectChanges,
    teamQueueLeft,
    projectIcons,
    projectGroups,
    /** A sign-in changed, so which owner is the person's own may have. */
    ownersChanged: () => {
      projectGroups.reconcile();
      groupsChanged();
    },
  };
}
