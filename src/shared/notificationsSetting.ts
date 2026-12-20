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
 * Whether a computer posts this notice. Priority cards alone keeps what the
 * phone's rule keeps (docs/phone-push.md, "Direct pushes"): a priority card
 * and a secret approval, whose crewmate waits on the person, but never an
 * answered reply, which neither marks.
 */
export function postsNotice(
  setting: NotificationsSetting,
  notice: { priority?: boolean; approval?: boolean },
) {
  return (
    setting.enabled &&
    (setting.cards === "every" || notice.priority === true || notice.approval === true)
  );
}
