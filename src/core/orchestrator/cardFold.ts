import type { Card, CardMessage } from "@shared/cards";
import type { CardStore } from "../storage/cardStore";
import { ownCard, type PutOffCaller } from "./cardPutOff";

/** The two marks a `close_card` call folds a card with; either may be missing. */
export type FoldMark = { into?: string; answersMessage?: number };

/** What the host reads before a close may carry a fold mark. */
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
};

// i18n-exempt: part of refusals served only to the author's model
const OR_UNMARKED = "Or close without folded_into and answers_message.";

/**
 * Why a close may not fold its card into another, or undefined when it may.
 * Typed facts only: whether the captain's words ask for the fold is the
 * author's judgment (docs/principles.md, "Put ambiguous judgments in agent
 * instructions").
 */
function foldRefusal(facts: FoldFacts): string | undefined {
  const { card, mark, into, message, messageCard } = facts;
  if (mark.into === undefined || mark.answersMessage === undefined)
    // i18n-exempt: a refusal served only to the author's model
    return `folded_into and answers_message go together: the card that now holds this one's content, and the captain's message asking for the fold. Pass both. ${OR_UNMARKED}`;
  // A card put aside is not one the captain is reading; one held for its
  // author's turn end is not marked aside, so it counts as open.
  if (!into || into.id === card.id || into.minimized)
    // i18n-exempt: a refusal served only to the author's model
    return `folded_into names another card that is open and not put aside, the one that now holds this card's content. ${OR_UNMARKED}`;
  if (
    message?.who !== "captain" ||
    message.at < card.createdAt ||
    !(message.cardId === into.id || (messageCard && ownCard(facts.caller, messageCard)))
  )
    // i18n-exempt: a refusal served only to the author's model
    return `answers_message names the captain's message asking for the fold: one on the card folded_into names or on another card of yours, written since this card opened. ${OR_UNMARKED}`;
  return undefined;
}

/** What a fold-marked close reads off the card service. */
export type FoldReads = {
  /** A card still on the stack. */
  open: (cardId: string) => Card | undefined;
  store: Pick<CardStore, "get" | "messageById">;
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

/**
 * Judges a close that carries either fold mark, throwing the refusal. Call it
 * before the card resolves: that write deletes the draft `unsent` reads.
 */
export function cardFold(
  actor: { kind: "firstmate" } | { kind: "crewmate"; taskId: string },
  card: Card,
  mark: FoldMark | undefined,
  reads: FoldReads,
): CardFold | undefined {
  if (!mark || (mark.into === undefined && mark.answersMessage === undefined)) return undefined;
  const into = reads.open(mark.into?.trim() ?? "");
  const message =
    mark.answersMessage === undefined ? undefined : reads.store.messageById(mark.answersMessage);
  const refusal = foldRefusal({
    caller:
      actor.kind === "crewmate"
        ? { actor: "crewmate", taskId: actor.taskId }
        : { actor: "firstmate" },
    card,
    mark,
    into,
    message,
    messageCard: message ? reads.store.get(message.cardId) : undefined,
  });
  if (refusal) throw new Error(refusal);
  const wrote =
    reads.thread().some((m) => m.who === "captain" && m.at >= card.createdAt) || reads.unsent();
  return {
    leaves: !wrote,
    told: (kept) => {
      // i18n-exempt: parts of a tool answer served only to a model
      if (!wrote) return ` Folded into "${into?.title}", so it left their screen.`;
      // i18n-exempt: parts of a tool answer served only to a model
      return kept
        ? " Your fold mark did not remove it: it holds the captain's reply, or something they picked or typed and did not send."
        : "";
    },
  };
}
