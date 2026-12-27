import type { Card } from "@shared/cards";
import { cardFold, type FoldMark } from "./cardFold";
import type { CardService } from "./cardService";
import type { CardServiceHost } from "./cardStackTypes";
import { LandedCard, type LandedCardHost } from "./landedCard";
import type { PutOffsHost } from "./putOffs";
import { answerTypedLine } from "./typedLineReply";

/** What these reach of `CardService` that it keeps to itself. */
type CardServiceReach = Pick<LandedCardHost, "read"> & {
  topPriority: (floor: number) => number;
  /** Shows a held card at once (`CardRelease.now`). */
  showNow: (cardId: string) => void;
};

/**
 * This fork's additions to the card stack (FORK.md), built here so that
 * `cardService.ts` stays close to upstream's text. `landed` is the one note
 * listing every change that merged on its own (docs/card-authoring.md, "The
 * Landed card").
 */
export function forkCardParts(
  host: CardServiceHost,
  cards: ReadonlyMap<string, Card>,
  stack: Pick<CardService, "shown" | "put" | "takeDown" | "thread">,
  reach: CardServiceReach,
) {
  const wakeFirst: Pick<PutOffsHost, "wakeFirst"> = host.wakeAuthor
    ? {
        wakeFirst: {
          raiseHeld: ({ minimized: _aside, ...card }, draft) => {
            stack.put({
              ...card,
              awaiting: "close-out",
              priority: reach.topPriority(card.priority),
            });
            const back = cards.get(card.id);
            if (draft && back) host.giveBackDraft?.(card.id, back.lifecycleId, draft);
          },
          held: (cardId) => cards.get(cardId)?.awaiting === "close-out",
          showNow: reach.showNow,
          wakeAuthor: host.wakeAuthor,
        },
      }
    : {};
  const landed = new LandedCard({
    cards: () => cards.values(),
    shown: (id) => stack.shown(id),
    get: (id) => cards.get(id),
    task: (id) => host.tasks.get(id),
    landedAt: (card) => host.landedAt?.(card),
    now: host.now,
    put: (card, options) => stack.put(card, options),
    takeDown: (id, reason) => stack.takeDown(id, reason),
    read: reach.read,
  });
  return {
    landed,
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
    /**
     * The cards drawn only as a row of another card: `runRows`' and the Landed card's lines, each
     * brought in step with the stack first, so a card is hidden only while one shows it.
     */
    cardRows: (runRows: () => ReadonlySet<string>): ReadonlySet<string> => {
      const lines = landed.reconcile();
      const rows = runRows();
      return lines.size === 0 ? rows : new Set([...rows, ...lines]);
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
            writtenAt: host.cardStore.writtenAt(staged, staged.body === cards.get(staged.id)?.body),
          }
        : {},
  };
}
