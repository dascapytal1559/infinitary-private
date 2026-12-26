import { wordedNoteDone } from "./cardLeave";
import { type Card, cardPresentation, isReadyDecision } from "./cards";
import { stepOffYou } from "./heldStep";
import { currentLanguage } from "./i18n/current";
import { wordSaid } from "./i18n/said";
import type { PanelNoteRow } from "./personal/contracts";
import { cardMerges, taskMovesOf } from "./taskMoves";
import type { ProjectView, TaskBoard, TaskView } from "./tasks";

// Frame transfers recognize unchanged rows by identity. Keep only the translation,
// not the card-dependent projection, for the lifetime of its immutable source row.
const wordedPlaces = new WeakMap<TaskView, { language: string; row: TaskView }>();

/**
 * Where a task runs in the language of whoever reads it (docs/i18n.md, "Saved
 * facts"): its place's `name` and `where` worded from the facts the core sends
 * beside their English, which stays for a fact this catalog cannot word. The
 * facts go once worded, so a reader of the presented task reads only words,
 * and presenting it again changes nothing.
 */
export function wordedTaskPlace<T extends TaskView>(task: T): T {
  if (!task.place?.said) return task;
  const language = currentLanguage();
  const held = wordedPlaces.get(task);
  if (held?.language === language) return held.row as T;
  const { said, ...place } = task.place;
  const name = typeof said.name === "string" ? said.name : wordSaid(said.name);
  const row = {
    ...task,
    place: { ...place, name: name ?? place.name, where: wordSaid(said.where) ?? place.where },
  };
  wordedPlaces.set(task, { language, row });
  return row;
}

/** Reconcile a wire waiting shortcut with the stack the shell can focus now.
 * Direct siblings use stage order; a gate-backed association uses the wire id.
 * The core admits the association first; locally only mask it or choose an
 * eligible sibling. Never invent waiting ahead of the board, or change holds.
 * Its place is worded first (`wordedTaskPlace`).
 */
export function presentTask<T extends TaskView>(task: T, cards: readonly Card[]): T {
  task = wordedTaskPlace(task);
  const associated = (card: Card) => card.taskId === task.id || card.id === task.waitingCardId;
  // INF-1293: putting a card aside does not give the captain the turn while
  // its author works or owes a reply. This masks only the placement shortcut:
  // openTask still restores the actual minimized cards, and ready decisions
  // and required captain actions keep their independent waiting associations.
  const authorWorking =
    task.status === "active" &&
    (task.workPosture?.state === "active" ||
      (!task.workPosture && task.activity === "running") ||
      cards.some((card) => associated(card) && card.awaiting === "answer"));
  const minimized = authorWorking
    ? undefined
    : cards.find((card) => card.minimized && associated(card));
  if (task.minimizedCardId !== minimized?.id) {
    const { minimizedCardId: _old, ...raw } = task;
    task = { ...raw, ...(minimized ? { minimizedCardId: minimized.id } : {}) } as T;
  }
  const waitingCard =
    task.waitingCardId && (task.status === "open" || task.status === "active")
      ? cards.find(
          (card) =>
            isReadyDecision(card) && (card.taskId === task.id || card.id === task.waitingCardId),
        )
      : undefined;
  const waitingCardId = waitingCard?.id ?? null;
  if (waitingCardId === task.waitingCardId) return task;
  // The card it waits on is another one here, or none: whether it merges,
  // and the moves the record's rule reads from it, follow (src/shared/taskMoves.ts).
  const { waitingCardMerges: _merges, moves: _moves, ...rest } = task;
  const presented = { ...rest, waitingCardId } as T;
  const moves = taskMovesOf(presented);
  return {
    ...presented,
    ...(cardMerges(waitingCard) ? { waitingCardMerges: true as const } : {}),
    ...(moves ? { moves } : {}),
  };
}

export function presentProjects(
  projects: ProjectView[],
  tasks: readonly TaskView[],
): ProjectView[] {
  const counts = new Map<string, number>();
  for (const task of tasks) {
    if (
      task.answerNoteId ||
      task.waitingCardId ||
      task.minimizedCardId ||
      (task.requiredAction &&
        !stepOffYou(task) &&
        (task.status === "open" || task.status === "active"))
    ) {
      counts.set(task.projectId, (counts.get(task.projectId) ?? 0) + 1);
    }
  }
  return projects.map((project) => ({
    ...project,
    counts: { ...project.counts, waitingOnYou: counts.get(project.id) ?? 0 },
  }));
}

/**
 * The open notes the Tasks panel's Notes section lists (docs/task-record.md, "Notes in Tasks"), and the phones' lists
 * with it (`PhoneTaskList.notes`). A note put aside and a crewmate's answer waiting for Done are left out: each keeps
 * its task's row in Waiting on you.
 */
export function isListedNote(card: Card, answerNotes: ReadonlySet<string | undefined>): boolean {
  return (
    cardPresentation(card) === "note" &&
    card.status === "ready" &&
    card.requiredActions === undefined &&
    !card.ended &&
    !card.minimized &&
    card.awaiting === undefined &&
    !answerNotes.has(card.id)
  );
}

/** What the window knows of its cards that the Notes rows read: which are new, and the one on screen. */
export type NoteViewing = { unread: readonly string[]; shown?: string | undefined };

/** The Notes rows, in the order the cards came; the panel orders them by its Order choice. */
function noteRows(
  tasks: readonly TaskView[],
  cards: readonly Card[],
  { unread, shown }: NoteViewing,
): PanelNoteRow[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const answers = new Set(tasks.map((task) => task.answerNoteId));
  return cards
    .filter((card) => isListedNote(card, answers))
    .map((card) => {
      const task = card.taskId ? byId.get(card.taskId) : undefined;
      const done = card.noteDone && wordedNoteDone(card.noteDone);
      return {
        cardId: card.id,
        title: card.title,
        key: task?.key ?? "",
        projectId: task?.projectId ?? "",
        ...(task?.tags?.length ? { tags: task.tags } : {}),
        createdAt: card.createdAt,
        ...(unread.includes(card.id) ? { unread: true as const } : {}),
        ...(shown === card.id ? { shown: true as const } : {}),
        ...(done ? { done: { label: done.label, restWords: done.restWords } } : {}),
      };
    });
}

export function presentBoard(
  board: TaskBoard,
  cards: readonly Card[],
  viewing?: NoteViewing,
): TaskBoard & { notes?: PanelNoteRow[] } {
  const tasks = board.tasks.map((task) => presentTask(task, cards));
  // A taskless message has no record to open. This is a row projection, never a saved task.
  for (const card of cards) {
    if (
      !card.minimized ||
      tasks.some((task) => task.minimizedCardId === card.id || task.id === card.taskId)
    )
      continue;
    if (card.taskId) continue;
    tasks.push({
      id: minimizedRowId(card.id),
      key: "",
      projectId: "",
      parentId: null,
      kind: "operation",
      title: card.title,
      goal: null,
      priority: card.priority,
      status: "open",
      activity: null,
      closedReason: null,
      startPolicy: "on-request",
      flags: { blocked: false, held: false, needsYou: false, ready: false },
      blockedBy: [],
      blocks: [],
      children: { total: 0, closed: 0 },
      assignee: null,
      model: null,
      tier: null,
      repo: null,
      delivery: null,
      outcomeSummary: null,
      waitingCardId: null,
      minimizedCardId: card.id,
      createdAt: card.createdAt,
      updatedAt: card.createdAt,
      startedAt: null,
      closedAt: null,
    });
  }
  const notes = viewing ? noteRows(tasks, cards, viewing) : [];
  return {
    ...board,
    tasks,
    projects: presentProjects(board.projects, tasks),
    ...(notes.length > 0 ? { notes } : {}),
  };
}

/** Stable id for the presentation-only row of a card with no task. */
export const minimizedRowId = (cardId: string): string => `minimized-card:${cardId}`;
