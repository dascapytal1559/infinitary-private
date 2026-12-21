import { FIRSTMATE_RECIPIENT } from "../storage/inboxStore";
import { FIRSTMATE_CARD_PREFIX } from "./cardEmit";
import type { CardServiceHost } from "./cardStackTypes";
import type { WaitAuthor } from "./cardWaits";
import type { CrewCore } from "./crewCore";
import { SUPERVISOR_STEER } from "./crewRuntime";

/** What the card service reads and wakes in the crew's lanes. */
export function cardLanes(
  core: CrewCore,
): Required<Pick<CardServiceHost, "choiceUnheard" | "waitAuthor">> {
  return {
    choiceUnheard: (card) => {
      const lane = card.id.startsWith(FIRSTMATE_CARD_PREFIX) ? FIRSTMATE_RECIPIENT : card.taskId;
      return lane !== undefined && core.options.inbox.holdsUndeliveredChoice(lane, card.id);
    },
    waitAuthor: cardWaitAuthor(core),
  };
}

/**
 * How a card that waited for work reaches its author through the crew's lanes
 * (docs/card-threads.md, "A card that waits for work"): the first mate's card
 * through its op notice, a crewmate's through a steer on its task.
 */
function cardWaitAuthor(core: CrewCore): WaitAuthor {
  return {
    wake: (card, wake) => {
      if (card.author === "firstmate")
        return core.hooks().notifyOp(wake, "agent", card.taskId) !== null;
      const taskId = card.taskId;
      if (!taskId) return false;
      void core.steer
        .steerInternal(taskId, wake, { ...SUPERVISOR_STEER, cardId: card.id })
        .catch(() => core.cards.recheckHeld());
      return true;
    },
    wakeRow: (card) => {
      const lane = card.author === "firstmate" ? FIRSTMATE_RECIPIENT : card.taskId;
      return lane === undefined ? undefined : core.options.inbox.waitOverRow(lane, card.id);
    },
    busy: (card) =>
      card.author === "crewmate" &&
      card.taskId !== undefined &&
      core.tasks.get(card.taskId)?.turn.busy === true,
    held: (card) =>
      card.author === "firstmate"
        ? core.hooks().firstmateCannotAnswer?.() !== undefined
        : card.taskId !== undefined && core.facts.laneHeld(card.taskId),
  };
}
