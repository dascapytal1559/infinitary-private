import type { Scenario } from "../mockProvider";
import { answering } from "../providerRequest";

/**
 * A replied decision waits for the work its answer names, and comes back when
 * that ends (docs/card-threads.md, "A card that waits for work"; the
 * captain's "it's no longer under my decision. It's now kind of waiting for
 * the workers, waiting for other cards to be ready"). The scripted authors
 * name what the fixture gave them to name: whether a real answer waits is a
 * real model's judgment.
 */
// e2e-typed-words: the captain's own lines in the cards' threads
export const PLAIN_QUESTION = "Does this change the saved layouts?";
export const PLAIN_ANSWER = "No. Saved layouts stay as they are.";
export const CONCERN = "The export work changes this screen, so let that finish first";
export const CONCERN_ANSWER = "Right, all three of these wait for the export work.";
export const MARKED_ANSWER = "This waits for the export work too.";
export const CREW_CONCERN = "Hold this one until the export work is in";
export const CREW_ANSWER = "It waits for the export work.";
export const CLOSE_WORK_PROMPT = "the export work is finished, close it";
export const RETURNED_BODY = "The export work is in, and this screen already uses it.";

/** Each fixture card's choices, which a revision keeps. */
export const CHOICES = [
  { id: "first", label: "The first one", default: true },
  { id: "second", label: "The second one" },
];

export type WaitingCardFixture = { id: string; title: string };

export type CardWaitsFixture = {
  /** The first mate's card the captain replies under. */
  first: WaitingCardFixture;
  /** The crewmates' cards its answer marks too. */
  others: readonly WaitingCardFixture[];
  /** The task all of them wait for. */
  work: { id: string; key: string };
};

export function cardWaits({ first, others, work }: CardWaitsFixture): Scenario {
  return () =>
    ({ isFirstmate, wantsStream, latestUserTail, hasToolResults }) => {
      if (!wantsStream || hasToolResults) return undefined;
      const named = answering(latestUserTail);
      if (!isFirstmate) {
        const card = others.find(({ id }) => latestUserTail.includes(id));
        if (!card || !latestUserTail.includes(CREW_CONCERN)) return undefined;
        return {
          calls: [
            {
              name: "reply",
              args: { card_id: card.id, text: CREW_ANSWER, waits_on: [work.key], ...named },
            },
          ],
        };
      }
      if (latestUserTail.includes(CLOSE_WORK_PROMPT))
        return {
          calls: [
            {
              name: "settle_task",
              args: {
                task_id: work.id,
                mode: "done",
                why: "finished",
                evidence: "The export opens with every column.",
                closing_sentence: "The export work is finished.",
              },
            },
          ],
        };
      if (latestUserTail.includes(`(${first.id}) waited for ${work.key}`))
        return {
          calls: [
            {
              name: "emit_card",
              args: {
                id: first.id,
                title: first.title,
                body: `<p>${RETURNED_BODY}</p>`,
                actions: CHOICES,
              },
            },
          ],
        };
      if (latestUserTail.includes(PLAIN_QUESTION))
        return {
          calls: [
            {
              name: "emit_card",
              args: { id: first.id, title: first.title, reply: PLAIN_ANSWER, ...named },
            },
          ],
        };
      if (latestUserTail.includes(CONCERN))
        return {
          calls: [
            {
              name: "emit_card",
              args: {
                id: first.id,
                title: first.title,
                reply: CONCERN_ANSWER,
                waits_on: [work.key],
                ...named,
              },
            },
            ...others.map((card) => ({
              name: "emit_card" as const,
              args: {
                id: card.id,
                title: card.title,
                reply: MARKED_ANSWER,
                waits_on: [work.key],
                ...named,
              },
            })),
          ],
        };
      return undefined;
    };
}
