import type { Scenario } from "../mockProvider";
import { answering, lookUpTask, sinceLastUser } from "../providerRequest";

/**
 * The captain asks for one task next, and the mock first mate makes it high
 * with update_task. Asked to say when the archive is exported, it puts up a
 * note marked High.
 */
export const LEVELS_RAISE_ASK = "please take the docs theme next";
export const LEVELS_RAISE_TASK = "Pick the docs theme";
export const LEVELS_NEWS_ASK = "tell me once the archive is exported";
export const LEVELS_NEWS_TITLE = "The archive is exported";

export const cardLevels: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream }) => {
    if (!isFirstmate || !wantsStream) return undefined;
    const { user, results } = sinceLastUser(body);
    if (user.includes(LEVELS_NEWS_ASK))
      return results.length > 0
        ? { text: "The note is up." }
        : {
            calls: [
              {
                name: "emit_card",
                args: {
                  title: LEVELS_NEWS_TITLE,
                  body: "<p>All 412 recordings are in the archive folder.</p>",
                  high: true,
                  answering: true,
                  ...answering(user),
                },
              },
            ],
          };
    if (!user.includes(LEVELS_RAISE_ASK)) return undefined;
    return (
      lookUpTask(LEVELS_RAISE_TASK, results, (task) => [
        { name: "update_task", args: { task, priority: 1 } },
      ]) ?? { text: "The docs theme goes next." }
    );
  };
