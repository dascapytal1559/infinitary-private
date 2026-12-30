import { advocateGuessChannels } from "../advocate/advocateGuess";
import { keptCallChannels } from "../call/keptCallChannels";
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
    ...advocateGuessChannels(services),
    ...keptCallChannels(services),
    "inf:cards:step-password": (
      input: Parameters<CoreServices["supervisor"]["hostOps"]["runStepPassword"]>[0],
    ) => services.supervisor.hostOps.runStepPassword(input),
    "inf:cards:bring-back": (cardId: string) =>
      services.supervisor.cardActions.bringBackNote(cardId),
    "inf:settings:notifications:cards": () => services.settings.getNotifications(),
  };
}
