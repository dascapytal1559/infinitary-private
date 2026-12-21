import { shellGroupsOf } from "../placed/shellGroups";
import { JobEnds, type Told } from "../session/conversationRules";
import type { AppDatabase } from "../storage/db";
import { JobStore } from "../storage/jobStore";
import type { TaskService } from "../tasks/taskService";
import { type JobExit, JobManager } from "./jobManager";

/**
 * Background jobs (R2): the manager, and `JobEnds`, which tells each end once.
 * An end is told through `tell`, which is read at each end because the agent
 * that tells it is built after the jobs.
 */
export function startHomeJobs(options: {
  db: AppDatabase;
  tasks: Pick<TaskService, "get" | "onChange">;
  now: () => number;
  tell: (end: JobExit) => Told;
  onChange: () => void;
}) {
  const rows = new JobStore(options.db);
  const jobEnds = new JobEnds({
    store: rows,
    tell: options.tell,
    now: options.now,
    log: (line) => console.warn(`[jobs] ${line}`),
  });
  const shellGroups = shellGroupsOf(options.tasks);
  const jobs = new JobManager({
    rows,
    onExit: (exit) => jobEnds.exited(exit),
    now: options.now,
    onChange: options.onChange,
    shellGroups,
  });
  return { jobEnds, shellGroups, jobs };
}
