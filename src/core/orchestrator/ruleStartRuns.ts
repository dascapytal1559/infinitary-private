import {
  type AutomationEventItem,
  type AutomationStartTask,
  eventsWords,
  fillScheduleDetails,
  startTaskWords,
} from "@shared/automation";
import * as m from "@shared/i18n/messages.generated";
import type { ScheduleRecord, ScheduleSpec, ScheduleStore } from "../storage/scheduleStore";
import { eventsFact } from "./automationEventItems";
import { localTimeZone } from "./calendar";
import type { RuleStartOutcome } from "./ruleStarts";
import { wakeOf } from "./scheduledWake";
import type { ListenedEvent, SchedulerOptions } from "./scheduler";
import type { TypedWake } from "./wakes";

/**
 * The Scheduler's side of a rule that starts a task (docs/automation.md, "A
 * rule that starts a task"): its runs, one for each event, and the check a
 * save of such a rule passes. `RuleStarts` files the tasks.
 */

/** What the Scheduler is given to start a task on each event of a rule that says so, with no first mate turn. */
export type RuleStartHooks = {
  /** Runs a write with the task writer owning it, so the run and its task commit together. */
  together: <T>(write: () => T) => T;
  /** Why a rule saved like this would start nothing. */
  refusal: (rule: Pick<ScheduleRecord, "prompt" | "projectId" | "startTask">) => string | undefined;
  /** Files the event's task, or hands the event to its thread's open one, inside that write. */
  begin: (rule: ScheduleRecord, run: number, event: AutomationEventItem) => RuleStartOutcome;
  /** What follows once the write is kept. */
  after: (outcome: RuleStartOutcome) => void;
  /** Whether a task is still to begin, and so to read its event off the rule's run. */
  unbegun: (taskId: string) => boolean;
};

/** What these runs use of the Scheduler. */
export type RuleStartRunsHost = {
  hooks: RuleStartHooks | undefined;
  store: ScheduleStore;
  now(): number;
  /** Wakes the first mate through the inbox and answers the row it queued. */
  wake(wake: TypedWake): number | null;
  handled?: ((integration: string, events: string[], at: number) => void) | undefined;
  projectOf?: ((id: string) => { key: string; name: string } | undefined) | undefined;
};

/** The host a Scheduler gives these runs: its own options, with its clock and its wake. */
export function ruleStartRunsHost(
  options: SchedulerOptions,
  now: () => number,
  wake: (wake: TypedWake) => number | null,
): RuleStartRunsHost {
  return { ...options, hooks: options.startTask, now, wake };
}

/** Whether a finished rule still has a task to begin, which reads its event off the rule's run. */
export function holdsUnbegunTask(
  options: Pick<SchedulerOptions, "store" | "startTask">,
  record: ScheduleRecord,
): boolean {
  const start = record.startTask && options.startTask;
  if (!start) return false;
  return options.store.runs(record.id).some((run) => (run.tasks ?? []).some(start.unbegun));
}

/** Whether two rules start the same task, whatever order their keys came in. */
export function sameStartTask(
  a: AutomationStartTask | undefined,
  b: AutomationStartTask | undefined,
): boolean {
  const key = (start: AutomationStartTask | undefined) =>
    JSON.stringify(start, (_key, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
        : value,
    );
  return key(a) === key(b);
}

/**
 * A rule that starts a task (docs/automation.md): one run for each event,
 * each in one write with what it came to, so a quit between two events
 * leaves the rest to the next look. The cursor moves with the last one;
 * an event already carried is never looked at again. A run whose task
 * started, or whose event had nothing to start, is handled at once; one
 * whose task could not be filed wakes the first mate with the reason.
 */
export function startEventTasks(
  host: RuleStartRunsHost,
  record: ScheduleRecord,
  fresh: readonly AutomationEventItem[],
  cursor: string,
  found: ListenedEvent,
): void {
  const start = host.hooks;
  if (!start) return;
  for (const [index, event] of fresh.entries()) {
    // The task a run before this one started may have changed the rule.
    const rule = host.store.get(record.id);
    if (rule?.state !== "enabled" || rule.revision !== record.revision) return;
    const last = index === fresh.length - 1;
    const firedAt = host.now();
    const plannedAt = host.store.freePlannedAt(rule.id, rule.revision, firedAt);
    const prompt = startTaskWords(rule.prompt, { plannedAt, timeZone: localTimeZone() });
    let outcome: RuleStartOutcome | undefined;
    start.together(() =>
      host.store.recordFire(
        {
          scheduleId: rule.id,
          revision: rule.revision,
          plannedAt,
          firedAt,
          catchUp: false,
          missed: 0,
          prompt,
          events: [event],
        },
        {
          nextFire: firedAt,
          state: last && found.once ? "completed" : "enabled",
          ...(last ? { cursor } : {}),
        },
        firedAt,
        (run) => {
          outcome = start.begin(rule, run, event);
          if (outcome.did === "failed") {
            if (outcome.heldOpen !== undefined)
              host.store.keepEvents(run, [{ ...event, heldOpen: outcome.heldOpen }]);
            return host.wake(notStarted(host, rule, run, event, found, outcome.reason));
          }
          host.store.settle(run, {
            delivery: "handled",
            at: firedAt,
            tasks: "task" in outcome ? [outcome.task] : [],
            cards: [],
            ...(outcome.did === "none" ? { found: m.automationFollowUpNoTask() } : {}),
          });
          return null;
        },
      ),
    );
    if (!outcome || outcome.did === "failed") continue;
    host.handled?.(found.integration, [event.id], firedAt);
    start.after(outcome);
  }
}

/** The first mate's wake for an event whose task could not be filed. */
function notStarted(
  host: RuleStartRunsHost,
  rule: ScheduleRecord,
  run: number,
  event: AutomationEventItem,
  found: ListenedEvent,
  reason: string,
): TypedWake {
  return wakeOf(
    rule,
    {
      prompt: fillScheduleDetails(rule.prompt, {
        plannedAt: host.now(),
        timeZone: localTimeZone(),
        missed: 0,
        events: eventsWords([event]),
      }),
      catchUp: false,
      missed: 0,
      run,
      events: eventsFact(found, 1, rule.spec),
      notStarted: reason,
    },
    rule.projectId ? host.projectOf?.(rule.projectId) : undefined,
  );
}

/**
 * A rule that starts a task is an event rule of its own project whose
 * every event starts one: an Only if is read by the first mate, whom this
 * rule never wakes, so it takes none.
 */
export function checkStartTask(
  { startTask: hooks }: Pick<SchedulerOptions, "startTask">,
  rule: {
    spec: ScheduleSpec;
    prompt: string;
    projectId?: string | undefined;
    startTask?: AutomationStartTask | undefined;
    card?: string | undefined;
    task?: string | undefined;
  },
): void {
  if (!rule.startTask) return;
  if (rule.spec.kind !== "event" || rule.card || rule.task)
    throw new Error(m.automationStartTaskNeedsEvent());
  if (rule.spec.waitsFor) throw new Error(m.automationStartTaskNoOnlyIf());
  const refused = hooks
    ? hooks.refusal({
        prompt: rule.prompt,
        startTask: rule.startTask,
        ...(rule.projectId ? { projectId: rule.projectId } : {}),
      })
    : m.automationStartTaskNeedsEvent();
  if (refused) throw new Error(refused);
}
