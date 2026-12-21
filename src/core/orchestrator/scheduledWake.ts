import type { ScheduleRecord } from "../storage/scheduleStore";
import type { TypedWake, WakeFacts } from "./wakes";

/** A rule's scheduled wake: its prompt as sent, its authority, the rule and its project. */
export function wakeOf(
  record: ScheduleRecord,
  run: {
    prompt: string;
    catchUp: boolean;
    missed: number;
    run: number;
    waited?: true;
    events?: { integration: string; label: string; count: number; onlyIf?: string };
    notStarted?: string;
  },
  project: { key: string; name: string } | undefined,
  repository?: { name: string; file: string; commit: string },
): TypedWake {
  const facts: WakeFacts = {
    kind: "scheduled",
    prompt: run.prompt,
    catchUp: run.catchUp,
    captainRequested: record.captainRequested === true,
    ...(run.missed > 0 ? { missed: run.missed } : {}),
    ...(run.waited ? { waited: true as const } : {}),
    ...(run.events ? { events: run.events } : {}),
    ...(run.notStarted !== undefined ? { notStarted: run.notStarted } : {}),
    run: run.run,
    rule: { id: record.id, ...(record.name ? { name: record.name } : {}) },
    ...(project ? { project } : {}),
    ...(repository ? { repository } : {}),
  };
  return { facts };
}
