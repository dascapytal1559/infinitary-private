import type { Card } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import type { ClosingGotIt } from "../storage/noteReturnRead";
import type { NoteReturnMark } from "./cardEvidence";
import type { CardServiceHost } from "./cardStackTypes";

/** One note back on the stack, with the press of Got it its return reversed. */
export type ReturnedNote = { card: Card; press?: string };

/** The card now up for the captain, and the note as it came back; absent when it was up already. */
export type NoteReturned = { card: string; note?: ReturnedNote };

type NoteReturnStack = {
  put(card: Card, returned: NoteReturnMark): void;
  topPriority(floor: number): number;
};

/**
 * A note the captain closed with Got it, brought back (docs/card-threads.md,
 * "Bringing back a note"): the same card reopened under its own id, so its
 * thread, files and reply field are its own, with what the press recorded
 * reversed in the same write. Coming back is no new showing of its words, so
 * the return keeps when they were last offered. The first mate may ask for it
 * on the captain's words; an author never can (`CardEmits.refuseAnsweredRevision`).
 */
export class NoteReturns {
  constructor(
    private readonly host: Pick<CardServiceHost, "cardStore" | "tasks">,
    private readonly cards: ReadonlyMap<string, Card>,
    private readonly stack: NoteReturnStack,
  ) {}

  returnable(cardId: string): boolean {
    return !this.cards.has(cardId) && this.host.cardStore.closingGotIt(cardId) !== undefined;
  }

  bringBack(cardId: string): NoteReturned | { refusal: string } {
    // Two windows, or a second press: it is up already, and is shown.
    if (this.cards.has(cardId)) return { card: cardId };
    const closing = this.host.cardStore.closingGotIt(cardId);
    const card = closing ? this.host.cardStore.get(cardId) : undefined;
    if (!closing || !card)
      return {
        refusal: this.host.cardStore.get(cardId)
          ? m.cardBringBackOtherRefusal()
          : m.cardBringBackGoneRefusal(),
      };
    return { card: cardId, note: this.reopen(card, closing) };
  }

  private reopen(stored: Card, { press, gotIt }: ClosingGotIt): ReturnedNote {
    // It comes back in front and free of the waits it was closed with.
    const { minimized: _aside, awaiting: _held, sentBackAt: _sentBack, ...card } = stored;
    this.host.cardStore.transaction(() => {
      this.host.tasks.capture.undoAcceptedAnswers(card.id, gotIt?.accepted);
      this.stack.put(
        { ...card, priority: this.stack.topPriority(card.priority) },
        { ...(press ? { undoes: press } : {}), offeredAt: this.host.cardStore.offeredAt(stored) },
      );
    });
    return { card, ...(press ? { press } : {}) };
  }
}
