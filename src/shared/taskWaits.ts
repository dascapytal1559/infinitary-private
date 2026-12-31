import { z } from "zod";
import { FACT_GAP } from "./factGap.ts";
import { dateTimeFormat } from "./i18n/format.ts";
import * as m from "./i18n/messages.generated";
import {
  dependencyWaitWords,
  type TaskStatusInput,
  type TaskStatusReading,
  waitChainWords,
} from "./taskPresentation";
import { workPostureLabel } from "./workPostureWords";

/** Read-only standing facts; absent on older homes, empty when nothing stands. */
export const taskWaitSchema = z.object({
  id: z.string(),
  kind: z.enum(["dependency", "checks", "run", "job", "allowance", "start", "decision", "backlog"]),
  label: z.string(),
  taskKeys: z.array(z.string()).optional(),
  since: z.number().optional(),
  /** The waited task was dropped, so the wait cannot end by itself. */
  dropped: z.boolean().optional(),
  next: z
    .object({
      kind: z.enum(["next-read", "check-back", "reset", "start"]),
      at: z.number(),
    })
    .optional(),
});
export type TaskWait = z.infer<typeof taskWaitSchema>;

/** The sandboxed record and the board use exactly the same local-clock formatter. */
function waitClock(at: number, now: number, zone?: string): string {
  const day = (value: number) =>
    dateTimeFormat({
      timeZone: zone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
    }).format(value);
  // Always include the zone: the repeated daylight-saving hour must identify an instant.
  return dateTimeFormat({
    timeZone: zone,
    ...(day(at) !== day(now) ? { month: "short" as const, day: "numeric" as const } : {}),
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(at));
}

export function taskWaitText(
  wait: TaskWait,
  now: number,
  detail = true,
  zone?: string,
  line?: NonNullable<TaskStatusInput["waitChain"]>,
): string {
  const recorded = detail && wait.since !== undefined ? waitClock(wait.since, now, zone) : null;
  // A lone task wait whose line goes further, or ends in a hold, says where
  // it stops in place of its label, as the tile does (INF-5578).
  if (line) {
    const words = waitChainWords(line, now);
    return recorded ? m.taskWaitLabelRecorded({ label: words, time: recorded }) : words;
  }
  if (!detail)
    return wait.next
      ? waitEventWords(wait.next.kind, wait.next.at, now, (at) => waitClock(at, now, zone))
      : "";
  // A task wait's label is the key it waits on, with its mark (`waitedTaskWords`).
  return waitToldAs(
    wait.kind === "dependency" ? m.taskWaitOn({ on: wait.label }) : wait.label,
    wait,
    now,
    zone,
  );
}

/**
 * A wait as a row under a sentence that already says Waiting on: a task wait
 * starts at its key instead of saying the words again.
 */
export function taskWaitRow(wait: TaskWait, now: number): string {
  return waitToldAs(wait.label, wait, now);
}

/** The label with the wait's next event and when it was recorded. */
function waitToldAs(label: string, wait: TaskWait, now: number, zone?: string): string {
  const clock = (at: number) => waitClock(at, now, zone);
  // A wait with no next event says nothing of time (INF-6805's plan, item 3), and no
  // line estimates an end. The one exception is below: background work says when it
  // began, a fact that already happened.
  const event = wait.next ? waitEventWords(wait.next.kind, wait.next.at, now, clock) : null;
  const recorded = wait.since !== undefined ? clock(wait.since) : null;
  // A known start, never a future event: background work has no end to name, so a job
  // wait without a next event says when it began. The whole line is one message so no
  // language is left with the English label.
  if (wait.kind === "job" && !event && wait.since !== undefined)
    return m.taskWaitBackgroundRunningSince({ time: clock(wait.since) });
  if (event && recorded) return m.taskWaitLineRecorded({ label, event, time: recorded });
  if (event) return m.taskWaitLine({ label, event });
  if (recorded) return m.taskWaitLabelRecorded({ label, time: recorded });
  return label;
}

type WaitEventKind = NonNullable<TaskWait["next"]>["kind"] | "events";

const WAIT_EVENT_WORDS: Record<WaitEventKind, (time: string) => string> = {
  "next-read": (time) => m.taskWaitNextRead({ time }),
  "check-back": (time) => m.taskWaitNextCheckBack({ time }),
  reset: (time) => m.taskWaitNextReset({ time }),
  start: (time) => m.taskWaitNextStart({ time }),
  events: (time) => m.taskWaitNextEvents({ time }),
};

const WAIT_DUE_WORDS: Record<WaitEventKind, (time: string) => string> = {
  "next-read": (time) => m.taskWaitDueRead({ time }),
  "check-back": (time) => m.taskWaitDueCheckBack({ time }),
  reset: (time) => m.taskWaitDueReset({ time }),
  start: (time) => m.taskWaitDueStart({ time }),
  events: (time) => m.taskWaitDueEvents({ time }),
};

/** A wait's next event at the local clock; `events` names several kinds due at once. */
function waitEventWords(
  kind: WaitEventKind,
  at: number,
  now: number,
  clock: (at: number) => string,
): string {
  return (at <= now ? WAIT_DUE_WORDS : WAIT_EVENT_WORDS)[kind](clock(at));
}

/**
 * Group only names, never facts; a standing overdue event stays before a
 * later event. `event` is null when no wait has a next event.
 */
export function taskWaitSummary(
  waits: readonly TaskWait[],
  now: number,
): { names: string; event: string | null } | null {
  if (!waits.length) return null;
  const groups = new Map<TaskWait["kind"], TaskWait[]>();
  for (const wait of waits) groups.set(wait.kind, [...(groups.get(wait.kind) ?? []), wait]);
  const plurals: Partial<Record<TaskWait["kind"], string>> = {
    dependency: "tasks",
    checks: "check watches",
    run: "watched runs",
    job: "jobs",
  };
  const names = [...groups]
    .map(([kind, entries]) =>
      entries.length === 1 ? entries[0]?.label : `${entries.length} ${plurals[kind] ?? "waits"}`,
    )
    .join(" + ");
  const events = waits
    .flatMap((wait) => (wait.next ? [{ wait, next: wait.next }] : []))
    .sort((a, b) => a.next.at - b.next.at);
  const first = events[0];
  if (!first) return { names, event: null };
  const tied = events.filter((wait) => wait.next.at === first.next.at);
  const kinds = new Set(tied.map((wait) => wait.next.kind));
  const event = waitEventWords(
    kinds.size === 1 ? first.next.kind : "events",
    first.next.at,
    now,
    (at) => waitClock(at, now),
  );
  return { names, event };
}

export const checksWait = (wait: TaskWait): boolean =>
  wait.kind === "checks" || wait.kind === "run";

/**
 * Where a lone task wait's line stops (`TaskView.waitChain`), only when that
 * says more than the task waited on: a further task, a time or an app
 * update (INF-5578). The board tile and the task card both name it.
 */
export function waitStopsOf(task: {
  waits?: readonly TaskWait[];
  waitChain?: TaskStatusInput["waitChain"];
}): { wait: TaskWait; line: NonNullable<TaskStatusInput["waitChain"]> } | undefined {
  const wait = task.waits?.length === 1 ? task.waits[0] : undefined;
  const line = task.waitChain;
  return wait?.kind === "dependency" &&
    line &&
    // The label may carry a mark after the key (`waitedTaskWords`); an older
    // home sends no keys, and its label is the bare key.
    (wait.taskKeys?.[0] ?? wait.label) === line.on &&
    (line.end !== undefined || line.until !== undefined || line.update)
    ? { wait, line }
    : undefined;
}

/**
 * A failed start's Could not start notice says what the task waits for, and
 * that it may start again by itself, so its Waiting for Start wait would
 * contradict it; the board's tile hides it the same way (`showsKanbanWait`).
 * A saved plan's status says it waits to be reopened, so its wait would only
 * say that again.
 */
function saidElsewhere(
  wait: TaskWait,
  task: { startNotice?: unknown; savedPlan?: boolean },
): boolean {
  return wait.kind === "backlog" && Boolean(task.startNotice || task.savedPlan);
}

type Started = {
  status?: string;
  startedAt?: number | null;
  activity?: string | null;
  waits?: readonly TaskWait[];
};

/** Whether work on it has begun, which moves its task waits and timed hold from the box to its row. */
export function recordStarted(task: Started): boolean {
  if (task.status === "done" || task.status === "dropped") return false;
  return !(task.status === "open" && task.startedAt == null && task.activity == null);
}

/**
 * The waits the record's Waits on row says: on a started task, its waits on
 * tasks that can still close and its timed hold. A dropped task keeps the
 * box, since it needs a decision.
 */
export function recordRowWaits(task: Started): TaskWait[] {
  if (!recordStarted(task)) return [];
  return (task.waits ?? []).filter(
    (wait) => (wait.kind === "dependency" && !wait.dropped) || (wait.kind === "start" && wait.next),
  );
}

/** Whether the row says the timed hold that the record's `hold` words. */
export function recordRowsHaveHold(task: Started): boolean {
  return recordRowWaits(task).some((wait) => wait.kind === "start");
}

/** One line of the Waits on row: the tasks it names, or one sentence. */
export type RecordWaitLine = {
  tasks: { key: string; words: string }[];
  words?: string;
  since?: number;
};

/**
 * The Waits on row's lines. Tasks whose waits read the same age share one; a
 * lone wait whose line goes further says where it stops.
 */
export function recordWaitLines(
  task: Started & {
    blockedBy: readonly string[];
    waitChain?: TaskStatusInput["waitChain"];
  },
  now: number,
  age: (at: number) => string,
  zone?: string,
): RecordWaitLine[] {
  const rows = recordRowWaits(task);
  if (!rows.length)
    return task.blockedBy.length
      ? [{ tasks: task.blockedBy.map((key) => ({ key, words: key })) }]
      : [];
  const lines: RecordWaitLine[] = [];
  const stops = waitStopsOf(task);
  const named: { key: string; words: string; since?: number }[] = [];
  for (const wait of rows) {
    if (wait.kind !== "dependency") continue;
    const key = wait.taskKeys?.[0] ?? wait.label;
    if (stops?.wait === wait)
      lines.push({ tasks: [{ key, words: waitChainWords(stops.line, now) }], since: wait.since });
    else named.push({ key, words: wait.label, since: wait.since });
  }
  // A key no wait names stays in the row.
  const said = new Set((task.waits ?? []).flatMap((wait) => wait.taskKeys ?? [wait.label]));
  for (const key of task.blockedBy) if (!said.has(key)) named.push({ key, words: key });
  const aged = (since?: number) => (since === undefined ? "" : age(since));
  let rest = named;
  while (rest[0]) {
    const first = rest[0];
    const same = rest.filter((each) => aged(each.since) === aged(first.since));
    lines.push({
      tasks: same.map(({ key, words }) => ({ key, words })),
      ...(first.since === undefined ? {} : { since: first.since }),
    });
    rest = rest.filter((each) => !same.includes(each));
  }
  for (const wait of rows) {
    if (wait.kind !== "start" || !wait.next) continue;
    const said = { time: waitClock(wait.next.at, now, zone), reason: wait.label };
    lines.push({
      tasks: [],
      words: wait.next.at <= now ? m.taskRecordHoldDue(said) : m.taskRecordHoldUntil(said),
    });
  }
  return lines;
}

/**
 * The record's existing attention box owns everything except checks, what its
 * Waits on row says, a lone job check-back and a backlog wait its notice or
 * its status already says.
 */
export function recordAttentionWaits(task: {
  status?: string;
  startedAt?: number | null;
  waits?: readonly TaskWait[];
  blockedBy?: readonly string[];
  hold?: unknown;
  queueWait?: unknown;
  activity?: string | null;
  waitingCardId?: string | null;
  startNotice?: unknown;
  savedPlan?: boolean;
}): TaskWait[] {
  const rows = new Set(recordRowWaits(task));
  const waits =
    task.waits?.filter(
      (wait) =>
        !rows.has(wait) &&
        wait.kind !== "checks" &&
        wait.kind !== "run" &&
        !saidElsewhere(wait, task) &&
        (wait.kind !== "decision" || !task.waitingCardId),
    ) ?? [];
  const box = Boolean(
    (task.hold && !recordRowsHaveHold(task)) ||
      task.queueWait ||
      (task.blockedBy?.length && !recordStarted(task)) ||
      task.activity === "interrupted" ||
      waits.some((wait) => wait.kind !== "job"),
  );
  return box ? waits : [];
}

/**
 * Only the task card calls this; the shared list status, and the hover
 * preview's, keep their short reason (INF-2528), except that a lone wait
 * names where its line stops and that task's hold (INF-5578, `taskStatusOf`).
 */
export function taskWaitStatus(
  task: TaskStatusInput & { waits?: readonly TaskWait[]; hold?: unknown },
  read: TaskStatusReading,
  now: number,
): TaskStatusReading {
  if (!task.waits?.length || read.mark === "done" || read.mark === "dropped") return read;
  const rows = recordRowWaits(task);
  // A timed hold's general words would hide which tasks the row says it waits on.
  const waited = rows.flatMap((wait) =>
    wait.kind === "dependency" ? [wait.taskKeys?.[0] ?? wait.label] : [],
  );
  const reading =
    waited.length &&
    task.workPosture?.reason === "timed-wait" &&
    read.reason === workPostureLabel(task.workPosture)
      ? { ...read, reason: dependencyWaitWords(waited) }
      : read;
  const owned = new Set([...recordAttentionWaits(task), ...rows].map((wait) => wait.id));
  const remaining = task.waits.filter(
    (wait) => !checksWait(wait) && !owned.has(wait.id) && !saidElsewhere(wait, task),
  );
  const reason = remaining
    .map((wait) =>
      taskWaitText(
        wait.kind === "decision" && reading.mark === "waiting" && reading.reason
          ? { ...wait, label: reading.reason }
          : wait,
        now,
      ),
    )
    .join("; ");
  if (reading.mark === "waiting" && remaining.some((wait) => wait.kind === "decision"))
    return { ...reading, reason };
  // Do not discard a distinct typed warning merely because another wait exists.
  // A wait the Waits on row says has no box sentence, so the list's short reason stays.
  const represented =
    !reading.reason ||
    task.workPosture?.reason === "checks" ||
    task.workPosture?.reason === "job" ||
    (task.workPosture?.reason === "captain" &&
      task.waits.some((wait) => owned.has(wait.id) && wait.kind === "decision")) ||
    (task.workPosture?.reason === "access" && task.workPosture.hold?.class === "no_headroom") ||
    (!rows.length &&
      (task.workPosture?.reason === "dependency" ||
        task.workPosture?.reason === "timed-wait" ||
        task.status === "open"));
  const warning =
    reading.outOfReach ||
    reading.mark === "starting" ||
    reading.mark === "interrupted" ||
    reading.mark === "waiting" ||
    task.startNotice ||
    task.savedPlan;
  if (!warning && represented) return { ...reading, reason };
  return reason
    ? {
        ...reading,
        reason: [reading.reason, reason].filter(Boolean).join(FACT_GAP),
      }
    : reading;
}
