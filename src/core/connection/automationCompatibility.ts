import type { ActionActor } from "@shared/actions";
import type { AutomationSpec } from "@shared/automation";
import * as m from "@shared/i18n/messages.generated";
import { contractChange, listsChange } from "./contractChanges";

/**
 * A schedule's further times of day (`automation-several-times.md`). An
 * older view reads a schedule strictly, so one rule holding `alsoAt` would
 * leave its whole automation list unreadable; it reads every other rule as
 * before, and is refused a change to a rule it cannot show, which would
 * otherwise save it with its first time alone (`keepSeveralTimes`).
 */
export const AUTOMATION_SEVERAL_TIMES = contractChange("automation-several-times");

/**
 * Rules from a project's own files (`project-file-rules.md`): an older view
 * reads a rule and the list strictly, so it reads the list without file
 * rules and without their faults, and is refused a change to a file rule.
 */
export const AUTOMATION_PROJECT_FILES = contractChange("project-file-rules");

/**
 * Which stop a waiting event rule has (`integration-use-on.md`): an older
 * view reads a rule strictly, so it gets the rule without `stoppedBy`.
 */
export const AUTOMATION_STOPPED_BY = contractChange("integration-use-on");

/**
 * A rule that starts a task (`automation-starts-a-task.md`): an older view
 * would offer Turn on for it and say the first mate gets its prompt, so it
 * reads the list without such a rule and is refused a change to one. The
 * captain's turn-on is each task's go, so it is never given unseen.
 */
export const AUTOMATION_STARTS_TASK = contractChange("automation-starts-a-task");

/**
 * A rule's At most open at once (`automation-start-task-cap.md`): an older
 * view reads a rule and a run strictly, so it gets the rule without
 * `maxOpen` and the run without `heldOpen`, and is refused a save of a rule
 * that has a cap, which would otherwise drop it.
 */
export const AUTOMATION_MOST_OPEN = contractChange("automation-start-task-cap");

/**
 * An event rule's event as typed facts (`automation-event-fact.md`): an older
 * view reads a rule strictly, so it gets the rule without `event` and shows
 * its English `when` as before.
 */
export const AUTOMATION_EVENT_FACT = contractChange("automation-event-fact");

/** The answers that carry rules: the list, and the one rule a save, a state change or an Apply answers. */
const RULE_ANSWERS = new Set([
  "inf:automation:list",
  "inf:automation:save",
  "inf:automation:state",
  "inf:automation:apply",
]);

type Listed = {
  rules?: readonly { id?: unknown; spec?: object; source?: unknown; startTask?: unknown }[];
};

function without(rule: unknown, fields: readonly string[]): unknown {
  if (!rule || typeof rule !== "object" || !fields.some((field) => field in rule)) return rule;
  const rest = { ...(rule as Record<string, unknown>) };
  for (const field of fields) delete rest[field];
  return rest;
}

function withoutMaxOpen(rule: unknown): unknown {
  const start =
    rule && typeof rule === "object" && "startTask" in rule ? rule.startTask : undefined;
  if (!start || typeof start !== "object" || !("maxOpen" in start)) return rule;
  const { maxOpen: _most, ...rest } = start as Record<string, unknown>;
  return { ...(rule as Record<string, unknown>), startTask: rest };
}

/** Each rule an answer carries, the list's or the one rule's, as `change` leaves it. */
function eachRule(value: unknown, change: (rule: unknown) => unknown): unknown {
  const list = value as Listed;
  return list && Array.isArray(list.rules)
    ? { ...list, rules: list.rules.map(change) }
    : change(value);
}

const severalTimes = (rule: { spec?: object }) =>
  rule.spec !== undefined && "alsoAt" in rule.spec && rule.spec.alsoAt !== undefined;

/** A run's history without `heldOpen`, which a view from before the cap reads as unknown. */
function withoutHeldOpen(runs: unknown): unknown {
  if (!Array.isArray(runs)) return runs;
  return runs.map((run: unknown) => {
    if (!run || typeof run !== "object" || !("heldOpen" in run)) return run;
    const { heldOpen: _held, ...rest } = run as Record<string, unknown>;
    return rest;
  });
}

/** The automation list without the rules a view from before the change cannot read. */
export function automationFor(
  channel: string,
  value: unknown,
  changes: readonly string[] | null | undefined,
): unknown {
  if (channel === "inf:automation:history")
    return listsChange(changes, AUTOMATION_MOST_OPEN) ? value : withoutHeldOpen(value);
  if (!RULE_ANSWERS.has(channel)) return value;
  const unread = [
    ...(listsChange(changes, AUTOMATION_STOPPED_BY) ? [] : ["stoppedBy"]),
    ...(listsChange(changes, AUTOMATION_EVENT_FACT) ? [] : ["event"]),
  ];
  if (unread.length > 0) value = eachRule(value, (rule) => without(rule, unread));
  if (!listsChange(changes, AUTOMATION_MOST_OPEN)) value = eachRule(value, withoutMaxOpen);
  if (channel !== "inf:automation:list") return value;
  const times = listsChange(changes, AUTOMATION_SEVERAL_TIMES);
  const files = listsChange(changes, AUTOMATION_PROJECT_FILES);
  const starts = listsChange(changes, AUTOMATION_STARTS_TASK);
  if (times && files && starts) return value;
  const list = value as Listed & { files?: unknown };
  if (!list || !Array.isArray(list.rules)) return value;
  const { files: _faults, ...rest } = list;
  return {
    ...(files ? list : rest),
    rules: list.rules.filter(
      (rule) =>
        (times || !severalTimes(rule)) &&
        (files || rule.source === undefined) &&
        (starts || rule.startTask === undefined),
    ),
  };
}

/** The changes that name an existing rule by its id, first in their request. */
const RULE_CHANGES = new Set([
  "inf:automation:save",
  "inf:automation:state",
  "inf:automation:delete",
  "inf:automation:notes-save",
]);

/**
 * Refuses a paired view from before the change a change to a rule it cannot
 * show: one from a project's files, one that starts a task, or one that runs
 * at several times a day, read just as the change is made: its save would
 * keep the first time alone. Another device may add times while that view's
 * edit is open, so the list it read proves nothing. A save is also refused
 * for a rule with an At most open at once the view cannot show.
 */
export function keepSeveralTimes(
  channel: string,
  args: readonly unknown[],
  actor: ActionActor,
  saved: (
    id: string,
  ) => { spec: AutomationSpec; source?: unknown; startTask?: { maxOpen?: number } } | undefined,
): void {
  if (!RULE_CHANGES.has(channel) || actor.kind !== "captain" || !actor.view) return;
  const times = listsChange(actor.viewChanges, AUTOMATION_SEVERAL_TIMES);
  const files = listsChange(actor.viewChanges, AUTOMATION_PROJECT_FILES);
  const starts = listsChange(actor.viewChanges, AUTOMATION_STARTS_TASK);
  const cap = listsChange(actor.viewChanges, AUTOMATION_MOST_OPEN);
  if (times && files && starts && cap) return;
  const first = args[0];
  const id = typeof first === "string" ? first : (first as { id?: string } | undefined)?.id;
  const rule = id === undefined ? undefined : saved(id);
  if (!rule) return;
  // A file rule is refused first: an older view could not show it at all.
  if (!files && rule.source !== undefined) throw new Error(m.projectFilesUpdateApp());
  if (!starts && rule.startTask !== undefined) throw new Error(m.automationStartTaskUpdateApp());
  // Its save would carry the task's ending without the cap it never read.
  if (!cap && channel === "inf:automation:save" && rule.startTask?.maxOpen !== undefined)
    throw new Error(m.automationStartTaskUpdateApp());
  if (!times && severalTimes(rule)) throw new Error(m.settingsAutomationUpdateForTimes());
}

/**
 * A preview asked about a saved rule (`automation-preview-rule.md`). A home
 * from before the change reads the request strictly and would refuse the
 * rule beside the schedule, so a view asks that home with the schedule alone,
 * and an interval's dates count from now there as they always did.
 */
export const AUTOMATION_PREVIEW_RULE = contractChange("automation-preview-rule");

/** A preview's arguments as `homeChanges`' home reads them. */
export function previewArgsFor(
  channel: string,
  args: unknown[],
  homeChanges: readonly string[] | null | undefined,
): unknown[] {
  if (channel !== "inf:automation:preview" || listsChange(homeChanges, AUTOMATION_PREVIEW_RULE))
    return args;
  return args.slice(0, 1);
}
