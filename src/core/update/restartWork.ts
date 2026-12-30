import { FIRSTMATE_SESSION_ID } from "@shared/firstmateSession";
import * as m from "@shared/i18n/messages.generated";
import type { JobManager } from "../jobs/jobManager";
import type { FirstmateAgent } from "../orchestrator/firstmateAgent";
import type { SecretsSettings } from "../secrets/settings";
import type { JobEnds } from "../session/conversationRules";
import type { RestartWork } from "./restartToLatest";

/**
 * What a restart of this computer would end, read from the owners of each
 * kind of work (docs/alpha.md, "Restart to latest"). Work on another
 * computer goes on there, so none of it is named.
 */
export function homeRestartWork(sources: {
  crew: { wouldStopHere(): string[]; cannotStopHere(): string[] };
  jobs: Pick<JobManager, "runningJobs">;
  jobEnds: Pick<JobEnds, "everyClientTask">;
  firstmate: Pick<FirstmateAgent, "isBusy">;
  secrets: Pick<SecretsSettings, "usesRunning">;
  tasks: { get(id: string): { title: string; deviceId?: string | null } | null | undefined };
  moved: () => void;
}): RestartWork {
  const titleOf = (owner: string) =>
    owner === FIRSTMATE_SESSION_ID
      ? m.settingsHomeUpdateFirstMate()
      : (sources.tasks.get(owner)?.title ?? owner);
  return {
    turns: () => sources.crew.wouldStopHere(),
    cannotStop: () => sources.crew.cannotStopHere(),
    atRisk: () => [
      ...sources.jobs.runningJobs().map(({ jobId, ownerId, startedAt }) => ({
        key: `job:${jobId}`,
        title: titleOf(ownerId),
        kind: "job" as const,
        startedAt,
      })),
      ...sources.jobEnds
        .everyClientTask()
        .filter(({ ownerId }) => !sources.tasks.get(ownerId)?.deviceId)
        .map(({ id, ownerId, startedAt }) => ({
          // A subagent its model resumed runs again under the id it had.
          key: `client:${ownerId}:${id}:${startedAt}`,
          title: titleOf(ownerId),
          kind: "client" as const,
          startedAt,
        })),
      ...(sources.firstmate.isBusy()
        ? [
            {
              key: "first-mate",
              title: m.settingsHomeUpdateFirstMate(),
              kind: "first-mate" as const,
              startedAt: 0,
            },
          ]
        : []),
      ...(sources.secrets.usesRunning() > 0
        ? [
            {
              key: "secret",
              title: m.viewHomeRestartSecretUse(),
              kind: "secret" as const,
              startedAt: 0,
            },
          ]
        : []),
    ],
    moved: sources.moved,
  };
}
