import { emoteMark } from "../../../src/core/orchestrator/emoteMarks";
import type { Scenario } from "../mockProvider";
import { answering, sinceLastUser } from "../providerRequest";

/**
 * The first mate puts up one card while the captain reads another: an
 * ordinary one for the backup, one it marks priority for the shop. Asked how
 * many trips are old it answers in words and a nod: words alone leave the
 * message unanswered, and the host's retry puts other words in their place.
 */
export const BACKUP_ASK = "check the weekly backup";
export const BACKUP_TITLE = "The weekly backup finished";
export const SHOP_ASK = "check the shop's payments";
export const SHOP_TITLE = "Payments are failing for shoppers";
export const TRIPS_ASK = "how many trips are older than five years";
export const TRIPS_ANSWER = "Nine of the 26 trips are older than five years.";

export const doNotDisturb: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream }) => {
    if (!isFirstmate || !wantsStream) return undefined;
    const { user, results } = sinceLastUser(body);
    if (user.includes(TRIPS_ASK)) return { text: `${TRIPS_ANSWER}\n${emoteMark("nod")}` };
    const backup = user.includes(BACKUP_ASK);
    if (!backup && !user.includes(SHOP_ASK)) return undefined;
    if (results.length > 0) return { text: "Checked." };
    return {
      calls: [
        {
          name: "emit_card",
          args: {
            ...(backup
              ? {
                  title: BACKUP_TITLE,
                  body: "<p>All 214 GB copied and read back without a fault.</p>",
                }
              : {
                  title: SHOP_TITLE,
                  body: "<p>Two of the last nine payments were refused by the bank's service.</p>",
                  priority: true,
                  actions: [
                    { id: "pause", label: "Pause payments", default: true },
                    { id: "keep", label: "Keep them on" },
                  ],
                }),
            answering: true,
            ...answering(user),
          },
        },
      ],
    };
  };
