import { z } from "zod";

/** Which cards the computers notify for while notifications are on, and each phone is pushed (`phonePushCards`). */
export const notifyCardsSchema = z.enum(["priority", "every"]);
export type NotifyCards = z.infer<typeof notifyCardsSchema>;

/** Settings -> General's notification choice. `cards` is kept while notifications are off. */
export const notificationsSettingSchema = z.object({
  enabled: z.boolean(),
  cards: notifyCardsSchema,
});
export type NotificationsSetting = z.infer<typeof notificationsSettingSchema>;

/**
 * Whether a computer posts this notice; a phone has its own rule
 * (`phoneTakesNotice`). `priority`, read as Urgent and High cards, keeps those
 * two and a secret approval, whose crewmate waits on the person, but never an
 * answered reply, which none of them marks.
 */
export function postsNotice(
  setting: NotificationsSetting,
  notice: { priority?: boolean; high?: boolean; approval?: boolean },
) {
  return (
    setting.enabled &&
    (setting.cards === "every" ||
      notice.priority === true ||
      notice.high === true ||
      notice.approval === true)
  );
}
