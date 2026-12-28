import type { CardServiceHost } from "./cardStackTypes";
import { SUPERVISOR_STEER } from "./crewRuntime";
import type { CrewSteer } from "./crewSteer";
import type { FirstmateHooks } from "./crewSupervisorOptions";

type WakeAuthor = NonNullable<CardServiceHost["wakeAuthor"]>;

/**
 * Wakes a put-off card's author before the card comes back (`PutOffs`): a
 * crewmate by a steer, the first mate by a turn, refused while it cannot answer.
 */
export function wakeCardAuthor(
  reach: () => { steer: Pick<CrewSteer, "steerInternal">; hooks: FirstmateHooks },
): WakeAuthor {
  return async (author, wake, cardId) => {
    const { steer, hooks } = reach();
    if (author.kind === "crewmate")
      return steer.steerInternal(author.taskId, wake, { ...SUPERVISOR_STEER, cardId });
    const cannot = hooks.firstmateCannotAnswer?.();
    if (cannot) throw new Error(cannot);
    hooks.notifyOp(wake, "scheduled");
  };
}
