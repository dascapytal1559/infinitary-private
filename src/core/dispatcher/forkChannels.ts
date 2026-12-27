import type { EndedCardsSetting } from "@shared/endedCardsSetting";
import type { CoreServices } from "../coreServices";
import { phonePushKeyChannels } from "../phonePushKey";
import { forkStarHandlers } from "./forkStarHandlers";

/**
 * Every channel only the fork serves (FORK.md), in one spread so the
 * dispatcher keeps upstream's length under the size check's warning line.
 * `inf:settings:notifications:set` stays in the dispatcher: it changes
 * upstream's own channel.
 */
export function forkChannels(services: CoreServices) {
  return {
    ...forkStarHandlers(services),
    ...phonePushKeyChannels(services),
    "inf:cards:step-password": (
      input: Parameters<CoreServices["supervisor"]["hostOps"]["runStepPassword"]>[0],
    ) => services.supervisor.hostOps.runStepPassword(input),
    "inf:settings:notifications:cards": () => services.settings.getNotifications(),
    "inf:settings:ended-cards:get": () => services.settings.getEndedCards(),
    "inf:settings:ended-cards:set": (choice: EndedCardsSetting) => {
      services.settings.setEndedCards(choice);
      if (choice === "auto") services.supervisor.cards.ended.closeAll();
      return services.settings.getEndedCards();
    },
  };
}
