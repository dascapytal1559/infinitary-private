import type { Core } from "@core/index";
import type { CardService } from "@core/orchestrator/cardService";
import { seedTask } from "@core/tasks/seedTask";
import type { CardMessage } from "@shared/cards";
import type { MockProviderServer, Scenario } from "../e2e/mockProvider";
import { answering } from "../e2e/providerRequest";
import { clearPhoneCards } from "./phoneCrewCards";

const SHORT_CARD_TITLE = "The tide table is up to date";
/** The captain's reply on the short card, whose answer waits for `top-bar-short-answer`. */
const SHORT_CARD_ASK = "Does it cover Sunday?";
const SHORT_CARD_ANSWER = "Yes: Sunday's tides are on its last row.";

/** The first mate's answer to the short card's reply, held so the journey sees Home while the reply waits (INF-1560). */
export const phoneShortCardAnswer: Scenario = () => (request) => {
  if (!request.isFirstmate || !request.wantsStream || request.hasToolResults) return undefined;
  if (!request.latestUserTail.includes(SHORT_CARD_ASK)) return undefined;
  const id = request.latestUserTail.match(/about: card (card-[\w-]+)/)?.[1];
  if (!id) return undefined;
  return {
    threadHeld: [
      {
        name: "emit_card",
        args: {
          id,
          title: SHORT_CARD_TITLE,
          reply: SHORT_CARD_ANSWER,
          ...answering(request.latestUserTail),
        },
      },
    ],
  };
};

/**
 * The computer's side of the top bar card: the long crewmate card the cards-revise and cards-top-bar parts read,
 * its revision, and its thread's lines and read mark.
 */
export function phoneTopBarControls(core: Core, firstMate: MockProviderServer) {
  const cards = core.services.supervisor.cards;
  let cardId = "";
  let raises = 0;
  // The card's task and story, which its revision reuses.
  let revision:
    | { taskId: string; story: (extra: string) => Parameters<CardService["emitCrewmateCard"]>[1] }
    | undefined;
  return {
    async command(command: string, body: () => Promise<string>): Promise<unknown> {
      switch (command) {
        // INF-6136: a crewmate's decision with the tallest head a card draws (its task's key, place and model, a
        // four-line title and a revised line), a body several screens long with a required question, three choices
        // and a thread; beside it a short first mate card, its neighbour in the row.
        case "POST top-bar-card": {
          await clearPhoneCards(core);
          // The cards-revise part raises the pair twice in one home, and each pair starts unread and with its own threads.
          raises += 1;
          core.services.supervisor.addFirstmateCard({
            id: `phone-top-bar-short-${raises}`,
            title: SHORT_CARD_TITLE,
            body: "<p>The harbour office posted this week's tide table.</p>",
            actions: [
              { id: "later", label: "Not now" },
              { id: "read", label: "Read it", default: true },
            ],
          });
          cards.closeOut({ kind: "firstmate" }, "turn-end");
          const surveying = seedTask(core.services.tasks, {
            id: `phone-top-bar-${raises}`,
            title: "Review what slowed the harbour survey",
            status: "idle",
          });
          const title =
            "The pilot boats and the survey launch slowed the north entrance chart; two fixes recommended";
          const reading = (text: string) => `<p>${text}</p>`.repeat(5);
          const story = (extra: string) => ({
            id: "harbour-slowdown",
            title,
            body: `<p>The north entrance chart waited on two things this week.</p>
              ${reading("The pilot boats took the survey launch's mornings, so the depth readings waited a day each time.")}
              <fieldset><legend>Which fix goes first?</legend>
              <label><input type="radio" name="first" required value="boats" data-inf-recommended> Give the launch its own mornings</label>
              <label><input type="radio" name="first" required value="sounder"> Fit a second depth sounder</label></fieldset>
              ${reading("A second depth sounder lets the pilot boats take readings on their own runs past the entrance.")}${extra}`,
            actions: [
              { id: "both", label: "Approve both fixes", default: true },
              { id: "first", label: "Approve the first fix only" },
              { id: "later", label: "Not now" },
            ],
          });
          cardId = cards.emitCrewmateCard(
            surveying.id,
            story(""),
            surveying.title,
            "Opus 5.5",
            "on Mac mini",
          );
          cards.closeOut({ kind: "crewmate", taskId: surveying.id }, "idle");
          const question = cards.addMessage(cardId, "captain", "Would a third boat help instead?");
          // The captain saw the first version, so the revision carries the revised line under the title.
          cards.seen(cardId, cards.shown(cardId)?.offerId ?? "");
          cards.emitCrewmateCard(
            surveying.id,
            {
              ...story("<p>A third boat would wait on the same sounder, so it would not help.</p>"),
              reply: "No: a third boat would wait on the same sounder.",
              answersMessage: question.id,
            },
            surveying.title,
            "Opus 5.5",
            "on Mac mini",
          );
          cards.closeOut({ kind: "crewmate", taskId: surveying.id }, "idle");
          cards.flushBroadcast();
          revision = { taskId: surveying.id, story };
          return {
            title,
            shortTitle: SHORT_CARD_TITLE,
            shortAsk: SHORT_CARD_ASK,
            key: core.services.tasks.get(surveying.id)?.key,
          };
        }
        // The crewmate revises that card again while the captain reads its thread.
        case "POST top-bar-card-revise": {
          if (!revision) throw new Error("top-bar-card-revise before top-bar-card");
          const added = "The launch's own mornings start on Monday.";
          cards.emitCrewmateCard(
            revision.taskId,
            {
              ...revision.story(`<p>${added}</p>`),
              reply: "I added when the launch's mornings start.",
            },
            "Review what slowed the harbour survey",
            "Opus 5.5",
            "on Mac mini",
          );
          cards.closeOut({ kind: "crewmate", taskId: revision.taskId }, "idle");
          cards.flushBroadcast();
          return { added };
        }
        case "GET top-bar-short-held":
          return { held: firstMate.heldThreadAnswers() };
        // The first mate answers the captain's reply on the short card.
        case "POST top-bar-short-answer": {
          firstMate.releaseThreadAnswer();
          return { answer: SHORT_CARD_ANSWER };
        }
        // One more line in that card's thread, from its crewmate or from the captain on another device.
        case "POST top-bar-thread-line": {
          const { who, text } = JSON.parse(await body()) as {
            who: CardMessage["who"];
            text: string;
          };
          cards.addMessage(cardId, who, text);
          return { ok: true };
        }
        // Another device shows that thread to its end.
        case "POST top-bar-thread-read": {
          const newest = cards.thread(cardId).messages.at(-1);
          if (!newest) throw new Error("top-bar-thread-read before top-bar-card");
          return await core.dispatch("inf:cards:thread-read", [cardId, newest.id]);
        }
        case "GET top-bar-thread": {
          const thread = cards.thread(cardId);
          return { read: thread.readThrough, newest: thread.messages.at(-1)?.id };
        }
      }
    },
  };
}
