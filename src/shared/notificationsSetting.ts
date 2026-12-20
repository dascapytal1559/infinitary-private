import { z } from "zod";

/** Which cards the computers notify for while notifications are on. */
export const notifyCardsSchema = z.enum(["priority", "every"]);
export type NotifyCards = z.infer<typeof notifyCardsSchema>;

/** Settings -> General's notification choice. `cards` is kept while notifications are off. */
export const notificationsSettingSchema = z.object({
  enabled: z.boolean(),
  cards: notifyCardsSchema,
});
export type NotificationsSetting = z.infer<typeof notificationsSettingSchema>;

/**
 * Whether a computer posts this notice. An answered reply is never marked
 * priority, so priority cards alone leaves it out, as the phone's rule does
 * (docs/phone-push.md, "Direct pushes").
 */
export function postsNotice(setting: NotificationsSetting, notice: { priority?: boolean }) {
  return setting.enabled && (setting.cards === "every" || notice.priority === true);
}
