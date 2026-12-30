import type { Card } from "@shared/cards";
import type { KeptCardDraft } from "@shared/putOff";
import type { CardEvidence } from "./cardEvidence";
import { cardFold, type FoldMark } from "./cardFold";
import type { CardService } from "./cardService";
import type { CardServiceHost } from "./cardStackTypes";
import { NoteReads } from "./noteReads";
import { NoteReturns } from "./noteReturns";
import type { PutOffsHost } from "./putOffs";
import { answerTypedLine } from "./typedLineReply";

/** What these reach of `CardService` that it keeps to itself. */
type CardServiceReach = {
  evidence: CardEvidence;
  drop: (id: string) => void;
  push: () => void;
  topPriority: (floor: number) => number;
  /** Shows a held card at once (`CardRelease.now`). */
  showNow: (cardId: string) => void;
  /** What the captain left on a put-off card, read before `put` closes its ended card. */
  leftOn: (cardId: string, draft: KeptCardDraft | undefined) => KeptCardDraft | undefined;
};

/**
 * This fork's additions to the card stack (FORK.md), built here so that
 * `cardService.ts` stays close to upstream's text.
 */
export function forkCardParts(
  host: CardServiceHost,
  cards: ReadonlyMap<string, Card>,
  stack: Pick<CardService, "put" | "thread">,
  reach: CardServiceReach,
) {
  const wakeFirst: Pick<PutOffsHost, "wakeFirst"> = host.wakeAuthor
    ? {
        wakeFirst: {
          raiseHeld: ({ minimized: _aside, ...card }, draft) => {
            const left = reach.leftOn(card.id, draft);
            stack.put({
              ...card,
              awaiting: "close-out",
              priority: reach.topPriority(card.priority),
            });
            const back = cards.get(card.id);
            if (left && back) host.giveBackDraft?.(card.id, back.lifecycleId, left);
          },
          held: (cardId) => cards.get(cardId)?.awaiting === "close-out",
          showNow: reach.showNow,
          wakeAuthor: host.wakeAuthor,
        },
      }
    : {};
  const returns = new NoteReturns(host, cards, {
    put: (card, returned) => stack.put(card, { returned }),
    topPriority: reach.topPriority,
  });
  return {
    reads: new NoteReads(host, reach.evidence, reach),
    returns,
    wakeFirst,
    /** A reply that names no card may answer a line typed outside one (`answerTypedLine`). */
    typedLine: (
      taskId: string,
      input: { cardId: string } & Parameters<typeof answerTypedLine>[3],
    ): string | undefined => {
      const id = input.cardId.trim();
      if (!id || cards.get(id) || host.cardStore.get(id)) return undefined;
      return answerTypedLine(host.tasks, taskId, id, input);
    },
    /** What `close_card`'s fold mark decides (`cardFold`). */
    fold: (actor: Parameters<typeof cardFold>[0], card: Card, mark: FoldMark | undefined) =>
      cardFold(actor, card, mark, {
        open: (into) => cards.get(into),
        store: host.cardStore,
        tasks: host.tasks,
        thread: () => stack.thread(card.id).messages,
        unsent: () => host.keptDraft?.(card.id, true) !== undefined,
      }),
    /** When a crewmate's card was written, for the model its head names. */
    writtenAt: (staged: Card) =>
      staged.author === "crewmate" && staged.modelId
        ? {
            writtenAt: host.cardStore.versionWrittenAt(
              staged,
              staged.body === cards.get(staged.id)?.body,
            ),
          }
        : {},
  };
}
