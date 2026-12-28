import { buttonLabel, NOTE_DONE_ACTION_ID } from "@shared/cardLeave";
import type { Card } from "@shared/cards";
import type { SaidPart } from "@shared/i18n/said";
import type { CardEvidence } from "./cardEvidence";
import type { CardServiceHost } from "./cardStackTypes";

type NoteReadStack = {
  drop(id: string): void;
  push(): void;
};

/** A note the captain read: Got it, or a saved answer's Done, closing it (`NoteReturns` reverses a Got it). */
export class NoteReads {
  constructor(
    private readonly host: Pick<CardServiceHost, "cardStore" | "captainResponded">,
    private readonly evidence: CardEvidence,
    private readonly stack: NoteReadStack,
  ) {}

  /**
   * The note leaves the stack as read, its past card naming the button the
   * captain pressed. Only an ordinary read (`note-read`) acknowledges its
   * message; a marked saved answer's acknowledgement belongs to its Done.
   * The press keeps what it recorded, so bringing the note back reverses it.
   */
  read(
    card: Card,
    labelSaid: SaidPart,
    submission: unknown,
    how: "note-read" | "answer-done",
  ): void {
    this.host.cardStore.transaction(() => {
      this.host.cardStore.resolve(card.id, "close", undefined, { how, by: "captain" });
      const gotIt =
        how === "note-read"
          ? { accepted: [...(this.host.captainResponded?.(card, "close") ?? [])] }
          : undefined;
      this.evidence.noteAction(
        { ...card, actions: [{ id: NOTE_DONE_ACTION_ID, ...buttonLabel(labelSaid) }] },
        NOTE_DONE_ACTION_ID,
        { closes: true, by: "captain", evidence: { source: "chrome", submission }, gotIt },
      );
    });
    this.stack.drop(card.id);
    this.stack.push();
  }
}
