import { type Card, type CardMessage, type CardMessageWho, cardAnswerer } from "@shared/cards";
import { currentLanguage } from "@shared/i18n/current";
import * as m from "@shared/i18n/messages.generated";
import { englishOf, type Said, wordSaid } from "@shared/i18n/said";
import { offeringKey } from "@shared/modelSlots";

export type ModelSwitchThreadCards = {
  values(): Iterable<Card>;
  addMessage(cardId: string, who: CardMessageWho, text: string): CardMessage;
};

/**
 * The thread line a task's change of model writes: the fact its Activity
 * line saved, then who answers the card's replies from now on. It is worded
 * in the app's language when it is written and kept as words, as a
 * revision's line is (`revisionLineWords`). The fact is a clause on
 * Activity, so it opens the line with a capital where its script has one,
 * and a clause the catalog already ends with a full stop drops it, since
 * the message puts its own after it.
 */
export function modelSwitchThreadWords(fact: Said, to: string): string {
  const words = (wordSaid(fact) ?? englishOf(fact)).trim().replace(/[.。]$/u, "");
  const change = words.charAt(0).toLocaleUpperCase(currentLanguage()) + words.slice(1);
  return m.cardThreadModelSwitched({ change, to });
}

/**
 * What marks a model change's timeline note as a host line of the thread
 * beside the task's record (`readTaskThread`), in the words a card's thread
 * gets. `thread` also keeps the note from compaction.
 */
export function threadLineData(fact: Said, to: string) {
  return { thread: 1, threadWords: modelSwitchThreadWords(fact, to) };
}

/** A task's open cards whose replies its crewmate answers, by id. */
export function crewmateAnsweredCards(
  cards: { values(): Iterable<Card> },
  taskId: string,
): string[] {
  return [...cards.values()]
    .filter((card) => card.taskId === taskId && cardAnswerer(card) === "crewmate")
    .map((card) => card.id);
}

/**
 * A started task's model changed (`TaskPlacement.recordMove`, through each
 * of its callers, or `CrewServing.recordServedModel`): one host line in
 * the thread of each of the task's open cards whose replies its crewmate
 * answers, so the captain sees which model now reads what they write there.
 * A card with no thread starts one, and an ended card gets no line. A host
 * line brings no card forward and sends no alert (`CardService.addMessage`).
 * A move that keeps the model, such as an account switch on the same model,
 * writes nothing. Called once the move committed, never inside the write that
 * records it, so a move that rolls back leaves no line.
 */
export function writeModelSwitchLines(
  cards: ModelSwitchThreadCards,
  taskId: string,
  move: { from: string | null; to: { provider: string; id: string }; toName: string },
  fact: Said,
): void {
  if (move.from === offeringKey(move.to)) return;
  const ids = crewmateAnsweredCards(cards, taskId);
  if (ids.length === 0) return;
  const text = modelSwitchThreadWords(fact, move.toName);
  for (const id of ids) cards.addMessage(id, "host", text);
}

/** `writeModelSwitchLines` as `CrewSupervisor` wires it: who it reaches is read at each call. */
export function modelSwitchLinesOf(
  reach: () => {
    cards: ModelSwitchThreadCards;
    turns: { modelName(model: { provider: string; id: string }): string };
  },
) {
  return (
    taskId: string,
    move: { from: string | null; to: { provider: string; id: string } },
    fact: Said,
  ): void => {
    const { cards, turns } = reach();
    writeModelSwitchLines(cards, taskId, { ...move, toName: turns.modelName(move.to) }, fact);
  };
}
