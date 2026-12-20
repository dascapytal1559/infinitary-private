import { contractChange, listsChange } from "@core/connection/contractChanges";
import { HOME } from "@shared/deviceNames";
import type { CoreInvokeChannel } from "@shared/ipc";
import type { NotificationsSetting } from "@shared/notificationsSetting";

/** A home that keeps which cards notify (`notification-cards.md`). */
const NOTIFICATION_CARDS = contractChange("notification-cards");

/** The home's notification choice; one without the change posts every card while its switch is on. */
export async function notificationCardsFrom(
  homeChanges: readonly string[] | null,
  ask: (channel: CoreInvokeChannel, args: unknown[]) => Promise<unknown>,
): Promise<NotificationsSetting> {
  if (listsChange(homeChanges, NOTIFICATION_CARDS))
    return (await ask("inf:settings:notifications:cards", [])) as NotificationsSetting;
  return {
    enabled: (await ask("inf:settings:notifications:get", [])) === true,
    cards: "every",
  };
}

/**
 * The choice as the home can take it: one without the change refuses the
 * second argument, and every card is what its switch already means.
 */
export function notificationArgsFor(
  channel: string,
  rawArgs: unknown[],
  homeChanges: readonly string[] | null,
): unknown[] {
  if (channel !== "inf:settings:notifications:set" || rawArgs.length < 2) return rawArgs;
  if (listsChange(homeChanges, NOTIFICATION_CARDS)) return rawArgs;
  if (rawArgs[0] === true && rawArgs[1] === "priority")
    throw new Error(`Update Infinitary on ${HOME.the} first.`);
  return rawArgs.slice(0, 1);
}
