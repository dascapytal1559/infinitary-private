import type { Card, CardMessage } from "@shared/cards";
import { CREWMATE_TAB_VIA } from "@shared/provenance";
import type { AskRecord } from "../storage/askStore";
import type { CardStore } from "../storage/cardStore";
import type { TaskService } from "../tasks/taskService";
import { ownCard, type PutOffCaller } from "./cardPutOff";

/**
 * What a `close_card` call names when the captain asked for its card to go:
 * the reply number, main-box message id or Crewmate tab citation,
 * and for a fold the card that now holds the content.
 */
export type FoldMark = {
  into?: string;
  answersMessage?: number;
  askId?: string;
  /** Set by the first mate's own tool: a step of its turns has read `askId`. */
  askRead?: boolean;
};

/** What the host reads before a close may carry the mark. */
type FoldFacts = {
  caller: PutOffCaller;
  /** The card being closed. */
  card: Card;
  mark: FoldMark;
  /** The card `folded_into` names, while it is on the stack. */
  into: Card | undefined;
  /** The thread line `answers_message` names, and the card it is on. */
  message: CardMessage | undefined;
  messageCard: Card | undefined;
  ask: AskRecord | undefined;
  tabAt: number | undefined;
  /** Whether that message reached the closing crewmate's task. */
  reached: boolean;
};

// i18n-exempt: part of refusals served only to the author's model
const OR_UNMARKED = "Or close without folded_into, answers_message and ask_id.";

/**
 * Which request a close names, or why it may not take its card off the stack.
 * Typed facts only: whether the captain's words ask for the card to go is the
 * author's judgment (docs/principles.md, "Put ambiguous judgments in agent
 * instructions").
 */
function foldRequest(facts: FoldFacts): Asked | string {
  const { card, mark, into, message, messageCard, ask } = facts;
  if ((mark.answersMessage === undefined) === (mark.askId === undefined))
    // i18n-exempt: a refusal served only to the author's model
    return `Name the captain's message asking for this card to go with exactly one of answers_message (a card reply's number) and ask_id (a message id or your Crewmate tab citation); folded_into only adds to either. ${OR_UNMARKED}`;
  // A card put aside is not one the captain is reading; one held for its
  // author's turn end is not marked aside, so it counts as open.
  if (mark.into !== undefined && (!into || into.id === card.id || into.minimized))
    // i18n-exempt: a refusal served only to the author's model
    return `folded_into names another card that is open and not put aside, the one that now holds this card's content. ${OR_UNMARKED}`;
  if (mark.askId?.trim() === CREWMATE_TAB_VIA) {
    if (facts.tabAt !== undefined && facts.tabAt > card.createdAt)
      return { line: undefined, at: facts.tabAt };
    // i18n-exempt: a refusal served only to the author's model
    return `Only a crewmate may use ask_id ${CREWMATE_TAB_VIA}, for a line the captain wrote in that task's Crewmate tab after this card opened. ${OR_UNMARKED}`;
  }
  if (mark.askId !== undefined) {
    const passed =
      facts.caller.actor === "crewmate" ? facts.reached : ask !== undefined && mark.askRead;
    if (!ask || ask.takenBackAt !== undefined || ask.at < card.createdAt || !passed)
      // i18n-exempt: a refusal served only to the author's model
      return `ask_id names a message of the captain's, not taken back, sent since this card opened, and ${facts.caller.actor === "crewmate" ? "passed to your task by a steer that named it" : "read by one of your turns"}. ${OR_UNMARKED}`;
    return { line: ask.typedUnder?.line, at: ask.at };
  }
  if (
    message?.who !== "captain" ||
    message.at < card.createdAt ||
    !(
      (card.ended && message.cardId === card.id) ||
      (into && message.cardId === into.id) ||
      (messageCard && ownCard(facts.caller, messageCard))
    )
  )
    // i18n-exempt: a refusal served only to the author's model
    return `answers_message names the captain's reply asking for this card to go: one on this ended card, on a card of yours or on the card folded_into names, written since this card opened. ${OR_UNMARKED}`;
  return { line: message.id, at: message.at };
}

/** What a marked close reads off the card service. */
export type FoldReads = {
  /** A card still on the stack. */
  open: (cardId: string) => Card | undefined;
  store: Pick<CardStore, "get" | "messageById">;
  tasks: Pick<TaskService, "capture">;
  /** The closing card's thread. */
  thread: () => CardMessage[];
  /** Whether the captain left a pick or words on the closing card unsent. */
  unsent: () => boolean;
};

export type CardFold = {
  /** False keeps the card on the stack, marked Ended. */
  leaves: boolean;
  /** What the author is told, given whether an ended card stayed. */
  told: (kept: boolean) => string;
};

/** The asking message: its thread line, when it has one, and when it was sent. */
type Asked = { line: number | undefined; at: number };

/** An explicit request supersedes older replies, but not unsent input or newer words. */
function heldByWords(card: Card, asked: Asked, reads: FoldReads): boolean {
  // Line numbers order every card's replies; a main-box message or tab line has none.
  return (
    reads.unsent() ||
    reads
      .thread()
      .some(
        (m) =>
          m.who === "captain" &&
          m.at >= card.createdAt &&
          (asked.line === undefined ? m.at > asked.at : m.id > asked.line),
      )
  );
}

/**
 * Judges a close that carries any of the mark's fields, throwing the refusal.
 * Call it before the card resolves: that write deletes the draft `unsent` reads.
 */
export function cardFold(
  actor: { kind: "firstmate" } | { kind: "crewmate"; taskId: string },
  card: Card,
  mark: FoldMark | undefined,
  reads: FoldReads,
): CardFold | undefined {
  if (
    !mark ||
    (mark.into === undefined && mark.answersMessage === undefined && mark.askId === undefined)
  )
    return undefined;
  const into = mark.into === undefined ? undefined : reads.open(mark.into.trim());
  const message =
    mark.answersMessage === undefined ? undefined : reads.store.messageById(mark.answersMessage);
  const askId = mark.askId?.trim();
  const tab = askId === CREWMATE_TAB_VIA;
  const ask = askId && !tab ? reads.tasks.capture.getAsk(askId) : undefined;
  const asked = foldRequest({
    caller:
      actor.kind === "crewmate"
        ? { actor: "crewmate", taskId: actor.taskId }
        : { actor: "firstmate" },
    card,
    mark,
    into,
    message,
    messageCard: message ? reads.store.get(message.cardId) : undefined,
    ask,
    tabAt:
      tab && actor.kind === "crewmate"
        ? reads.tasks.capture.crewmateTabWords(actor.taskId)?.at
        : undefined,
    reached:
      actor.kind === "crewmate" &&
      ask !== undefined &&
      reads.tasks.capture.askReached(actor.taskId, ask.id),
  });
  if (typeof asked === "string") throw new Error(asked);
  const held = heldByWords(card, asked, reads);
  return {
    leaves: !held,
    told: (kept) => {
      if (!held)
        return into
          ? // i18n-exempt: parts of a tool answer served only to a model
            ` Folded into "${into.title}", so it left their screen.`
          : // i18n-exempt: parts of a tool answer served only to a model
            " It left their screen, as they asked.";
      // i18n-exempt: parts of a tool answer served only to a model
      return kept
        ? " Naming their message did not remove it: it holds a later reply of the captain's, or something they picked or typed and did not send."
        : "";
    },
  };
}
