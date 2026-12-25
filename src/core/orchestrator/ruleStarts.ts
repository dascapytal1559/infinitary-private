import { randomBytes } from "node:crypto";
import {
  type AutomationEventItem,
  EVENT_WORD,
  startTaskMaxOpen,
  startTaskWords,
} from "@shared/automation";
import * as m from "@shared/i18n/messages.generated";
import { said, saidLine } from "@shared/i18n/said";
import { fenced, fencedListReminder, fencedSpans } from "@shared/outsideData";
import { shortTaskTitle } from "@shared/taskTitle";
import type { RecordedRun, ScheduleRecord } from "../storage/scheduleStore";
import type { TaskRecord } from "../storage/taskRecords";
import type { StartedBy } from "../tasks/taskOrigin";
import type { TaskService } from "../tasks/taskService";
import { localTimeZone } from "./calendar";
import type { CrewSteer } from "./crewSteer";
import type { CrewWatch } from "./crewWatch";
import type { TaskIntake } from "./intake";
import { type BriefPart, parseSpawnIntent, type SpawnIntent } from "./intentBrief";
import type { TypedWake } from "./wakes";

/**
 * A rule that starts a task (docs/automation.md): each event of an event
 * rule with this ending files one task from the rule's saved words and
 * starts it, with no first mate turn. While a task the rule started for the
 * event's thread is open, the event goes to that task instead; while it has
 * its At most open at once open, any other event wakes the first mate.
 *
 * `begin` writes only records, so the Scheduler runs it in the write that
 * records the rule's run: a quit leaves both or neither. `after` does what a
 * record cannot - sweep the queue, hand the event to its conversation - once
 * that write is kept; a quit before it loses nothing, since every boot
 * sweeps both.
 *
 * Nobody stands between the event and the crewmate, so its words are never
 * the task's: they stay on the run, reach the crewmate fenced as data, and
 * the record keeps only the words the rule's owner saved and the event's
 * one-word facts.
 */

/** What one event of a rule came to. */
export type RuleStartOutcome =
  | { did: "started"; task: string }
  | { did: "joined"; task: string; wake: TypedWake }
  /** A follow-up with no open task for its thread. */
  | { did: "none" }
  /** Nothing was filed, so the first mate hears the event with the reason. */
  | { did: "failed"; reason: string; heldOpen?: number };

/** The label an event's words are fenced under when its integration fences none. */
const EVENT_DATA_FENCE = "event-data";

/** Where the receipt of a brief stands in for the event's words, which only the run keeps. */
// i18n-exempt: served only to a crewmate reading its own record
const KEPT_ON_THE_RUN = "[the event's words, kept on the automation's run]";

type RuleStartsHost = {
  tasks: TaskService;
  now(): number;
  /** Files the task quietly, inside the caller's write (`Intake.plan`). */
  plan(input: {
    title: string;
    intent: SpawnIntent;
    repoId: string;
    priority?: number;
    startPolicy: "when-ready";
    origin: { kind: "automation"; ruleId: string; name?: string; run: number; started: StartedBy };
  }): TaskRecord;
  announcePlanned(records: readonly TaskRecord[]): void;
  sweepGates(now: number): unknown;
  /** Records the wake on the task's lane, inside the caller's write (`ruleEventSteers`). */
  recordEvent(taskId: string, wake: TypedWake): void;
  /** Takes the task's lane on once the write is kept (`ruleEventSteers`). */
  deliverEvent(taskId: string, wake: TypedWake): void;
  /** The task's conversation is about to hold these words from outside (`IntegrationsService.noteWords`). */
  noteWords(taskId: string, text: string): void;
};

/** The crew's parts a rule's start reaches, wired once the crew is built. */
export function ruleStartsFor(
  crew: { intake: TaskIntake; watch: CrewWatch; steer: CrewSteer },
  options: {
    tasks: TaskService;
    now: () => number;
    integrations?: { noteWords?: (taskId: string, text: string) => void } | undefined;
  },
): RuleStarts {
  return new RuleStarts({
    tasks: options.tasks,
    now: options.now,
    plan: (input) => crew.intake.plan(input, undefined, true),
    announcePlanned: (records) => crew.intake.announcePlanned(records),
    sweepGates: (at) => crew.watch.sweepGates(at),
    recordEvent: (taskId, wake) => crew.steer.ruleEvents.recordEvent(taskId, wake),
    deliverEvent: (taskId, wake) => crew.steer.ruleEvents.deliverEvent(taskId, wake),
    noteWords: (taskId, text) => options.integrations?.noteWords?.(taskId, text),
  });
}

/** The runs as a brief reads its event back (`ScheduleStore.run`). */
export type RuleStartRuns = { run(id: number): RecordedRun | undefined };

export class RuleStarts {
  private runs: RuleStartRuns | undefined;

  constructor(private readonly host: RuleStartsHost) {}

  /** Bound once the Scheduler's store exists, which is built after the crew. */
  bindRuns(runs: RuleStartRuns): void {
    this.runs = runs;
  }

  /** One event's task, filed or found, inside the write that records its run. */
  begin(rule: ScheduleRecord, run: number, event: AutomationEventItem): RuleStartOutcome {
    const thread = word(event.thread);
    const open = thread && this.host.tasks.capture.openThreadTask(rule.id, thread);
    if (open) {
      const wake = joinWake(rule, event);
      this.host.noteWords(open, event.summary);
      this.host.recordEvent(open, wake);
      return { did: "joined", task: open, wake };
    }
    if (event.followUp) return { did: "none" };
    const most = startTaskMaxOpen(rule.startTask ?? {});
    const count = this.host.tasks.capture.openRuleTasks(rule.id);
    if (count >= most) return { did: "failed", reason: atMost(count, most), heldOpen: count };
    try {
      // A refusal part way takes back its own writes and leaves the run's.
      const filed = this.host.tasks.together(() => this.file(rule, run, event, thread));
      return { did: "started", task: filed.id };
    } catch (caught) {
      return { did: "failed", reason: caught instanceof Error ? caught.message : String(caught) };
    }
  }

  /** What follows once the run and its task are kept. */
  after(outcome: RuleStartOutcome): void {
    if (outcome.did === "joined") {
      this.host.deliverEvent(outcome.task, outcome.wake);
      return;
    }
    if (outcome.did !== "started") return;
    const record = this.host.tasks.get(outcome.task);
    if (record) this.host.announcePlanned([record]);
    void this.host.sweepGates(this.host.now());
  }

  /** Why a rule saved like this would start nothing on any event; undefined when it can. */
  refusal(rule: Pick<ScheduleRecord, "prompt" | "projectId" | "startTask">): string | undefined {
    if (!rule.projectId) return m.automationStartTaskNeedsProject();
    if (!this.repositoryOf(rule.projectId)) return m.automationStartTaskNoRepository();
    try {
      intentOf(rule, rule.prompt);
      return undefined;
    } catch (caught) {
      return caught instanceof Error ? caught.message : String(caught);
    }
  }

  /**
   * The event that started the task, for its brief: fenced as data, and left
   * out of the receipt, so the words stay on the run alone. Undefined for
   * any other task.
   */
  briefSection(taskId: string): BriefPart[] | undefined {
    const start = this.host.tasks.capture.ruleStart(taskId);
    if (!start) return undefined;
    const event =
      start.run === undefined
        ? undefined
        : this.runs?.run(start.run)?.events?.find((item) => item.id === start.started.event);
    // i18n-exempt: served only to the crewmate
    const lead = `The event that started this task${start.name ? `, from the automation "${start.name}"` : ""}:`;
    // i18n-exempt: served only to the crewmate
    const later = start.started.thread
      ? "\nLater events on the same thread reach you here while this task is open."
      : "";
    if (!event)
      // i18n-exempt: served only to the crewmate
      return [`${lead}\nIts words are no longer kept.${later}`];
    const words = eventWords(event);
    this.host.noteWords(taskId, words);
    return [`${lead}\n`, { text: words, kept: KEPT_ON_THE_RUN }, ...(later ? [later] : [])];
  }

  /** Whether a task is still to begin: its brief has yet to read its event. */
  unbegun(taskId: string): boolean {
    return this.host.tasks.get(taskId)?.status === "open";
  }

  private file(
    rule: ScheduleRecord,
    run: number,
    event: AutomationEventItem,
    thread: string | undefined,
  ): TaskRecord {
    const refused = this.refusal(rule);
    const repoId = rule.projectId && this.repositoryOf(rule.projectId);
    if (refused || !repoId) throw new Error(refused);
    const words = startTaskWords(rule.prompt, {
      plannedAt: this.host.now(),
      timeZone: localTimeZone(),
    });
    const ref = word(event.ref);
    const id = idOf(event);
    const filed = this.host.plan({
      title: shortTaskTitle(rule.name ?? words),
      // i18n-exempt: served to the crewmate as the first line of its goal
      intent: intentOf(rule, id ? `Event id: ${id}\n${words}` : words),
      repoId,
      ...(rule.startTask?.priority !== undefined ? { priority: rule.startTask.priority } : {}),
      startPolicy: "when-ready",
      origin: {
        kind: "automation",
        ruleId: rule.id,
        ...(rule.name ? { name: rule.name } : {}),
        run,
        started: { event: event.id, ...(ref ? { ref } : {}), ...(thread ? { thread } : {}) },
      },
    });
    // The captain's turn-on of the rule is the go (docs/task-graph.md, "A queued task's go").
    this.host.tasks.starts.recordGo(filed.id, "rule", saidLine(said("recordGoRule")), false);
    return filed;
  }

  /** The project's own repository while it is there, else its first. */
  private repositoryOf(projectId: string): string | undefined {
    const projects = this.host.tasks.projects;
    const repositories = projects.repositoriesOf(projectId);
    const own = projects.get(projectId)?.repoId;
    return (repositories.find((repo) => repo.id === own) ?? repositories[0])?.id;
  }
}

/** Why an event past the rule's At most open at once wakes the first mate instead of starting a task. */
function atMost(count: number, most: number): string {
  // i18n-exempt: served only to the first mate, in its wake for this event
  return `This automation already has ${count} of its tasks open, the most it keeps open at once (${most}).`;
}

/** The task's intent: the rule's words as its goal, since the captain gave none for this one task. */
function intentOf(rule: Pick<ScheduleRecord, "startTask">, goal: string): SpawnIntent {
  return parseSpawnIntent({
    goal,
    constraints: (rule.startTask?.constraints ?? []).map(({ kind, text }) => ({
      kind,
      ...(text ? { text } : {}),
    })),
  });
}

/** A word that may stand outside the fence, checked again where it leaves it. */
function word(value: string | undefined): string | undefined {
  return value !== undefined && EVENT_WORD.test(value) ? value : undefined;
}

/** The one word an agent may name the event by: its sender's id, else the integration's. */
function idOf(event: AutomationEventItem): string | undefined {
  return word(event.ref) ?? word(event.id);
}

/** The event's words between marks, whatever its integration fences, and the line that says what they are. */
function eventWords(event: AutomationEventItem): string {
  const summary = fencedSpans(event.summary).length
    ? event.summary
    : fenced(event.summary, {
        label: EVENT_DATA_FENCE,
        value: randomBytes(8).toString("hex"),
        at: Date.now(),
      });
  const labels = new Set(fencedSpans(summary).map((span) => span.label));
  return [summary, ...[...labels].map(fencedListReminder)].join("\n");
}

function joinWake(rule: ScheduleRecord, event: AutomationEventItem): TypedWake {
  const id = idOf(event);
  return {
    facts: {
      kind: "automation-event",
      ...(rule.name ? { rule: rule.name } : {}),
      ...(id ? { id } : {}),
      ...(event.followUp ? { followUp: true as const } : {}),
      event: eventWords(event),
    },
  };
}
