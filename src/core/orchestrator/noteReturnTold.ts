import type { Card } from "@shared/cards";
import { FIRSTMATE_RECIPIENT } from "../storage/inboxStore";
import { TaskService } from "../tasks/taskService";
import { cardEmitter } from "./cardIds";
import type { CrewCore } from "./crewCore";
import type { ReturnedNote } from "./noteReturns";

/** The name `inbox_once` keeps once a note's author needs no word that this press was reversed. */
const told = (press: string) => `note-back:${press}`;

/**
 * What the captain's Got it told is taken back with it (docs/card-threads.md,
 * "Bringing back a note"). The author's "read your note" line leaves the lane
 * unread, and nothing more is said; an author that read it already hears the
 * note is open again on its next turn (`notesBackToTell`), never by a turn
 * of its own. So does the first mate's unread wake to close the task of a
 * finished crewmate, whose note is up again. Words sent with the press stay sent.
 */
export function withdrawGotItTold(
  core: Pick<CrewCore, "options" | "steer">,
  { card, press }: ReturnedNote,
): void {
  const taskId = card.taskId;
  const record = taskId ? core.options.tasks.get(taskId) : undefined;
  if (!taskId || !record || TaskService.isClosed(record)) return;
  if (cardEmitter(card.id, taskId) !== "crewmate") return;
  const { inbox } = core.options;
  const lines = inbox
    .allFor(taskId)
    .filter(
      ({ facts }) =>
        facts?.kind === "card-closed" && facts.read === true && facts.card.id === card.id,
    );
  const taken = core.steer.takeBack(
    taskId,
    lines.map((row) => row.id),
  );
  if (press && taken.length > 0) inbox.recordOnce(taskId, told(press));
  inbox.withdraw(
    inbox
      .allFor(FIRSTMATE_RECIPIENT)
      .filter(
        ({ facts }) =>
          facts?.kind === "idle-asked" && facts.finished === true && facts.task.id === taskId,
      )
      .map((row) => row.id),
  );
}

/** The notes the captain brought back whose crewmate read the Got it and has not heard of the return. */
export type NotesBack = { text: string; presses: string[] };

/**
 * What a crewmate's turn opens with once a note it was told is closed is
 * open again. Read from the open cards' own openings, so a restart keeps it.
 */
export function notesBackToTell(core: CrewCore, taskId: string): NotesBack | undefined {
  const { cardStore, inbox } = core.options;
  const back = core.cards.openCardsFor(taskId).flatMap(({ id }) => {
    const card: Card | undefined = core.cards.get(id);
    if (!card?.lifecycleId || cardEmitter(id, taskId) !== "crewmate") return [];
    const press = cardStore.reversedGotIt(id, card.lifecycleId);
    return press && !inbox.woken(taskId, told(press)) ? [{ card, press }] : [];
  });
  if (back.length === 0) return undefined;
  return {
    text: noteBackNote(back.map(({ card }) => card)),
    presses: back.map(({ press }) => press),
  };
}

/** The crewmate's session took the turn that says so. */
export function notesBackTold(core: CrewCore, taskId: string, back: NotesBack | undefined): void {
  for (const press of back?.presses ?? []) core.options.inbox.recordOnce(taskId, told(press));
}

export function noteBackNote(cards: readonly Pick<Card, "id" | "title">[]): string {
  const named = cards.map((card) => `"${card.title}" (${card.id})`).join(", ");
  return cards.length === 1
    ? // i18n-exempt: served to the crewmate's model, never shown to a person
      `The captain brought back your note ${named}, so their Got it on it no longer stands: it is open again under its own id with its thread, and you may update it under that id. It asks nothing of you by itself.`
    : // i18n-exempt: served to the crewmate's model, never shown to a person
      `The captain brought back your notes ${named}, so their Got it on them no longer stands: each is open again under its own id with its thread, and you may update it under that id. They ask nothing of you by themselves.`;
}
