import type { ScriptedCall } from "../../helpers/scriptedCalls";
import type { Scenario } from "../mockProvider";
import { lookUpTask, sinceLastUser } from "../providerRequest";

/**
 * The captain asks for one task next, and the mock first mate makes it high
 * with update_task. Asked what happened overnight, it puts up a note of each
 * level, High first and the Disaster last.
 */
export const LEVELS_RAISE_ASK = "please take the docs theme next";
export const LEVELS_RAISE_TASK = "Pick the docs theme";
export const LEVELS_NEWS_ASK = "tell me what happened overnight";
export const LEVELS_QUICK_TITLE = "The harbour copy waits for a read";
export const LEVELS_BROKEN_TITLE = "The photo archive is down";
export const LEVELS_DOWN_TITLE = "The order service stopped";

const note = (title: string, body: string, mark: Record<string, true>): ScriptedCall => ({
  name: "emit_card",
  args: { title, body, ...mark },
});

export const cardLevels: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream }) => {
    if (!isFirstmate || !wantsStream) return undefined;
    const { user, results } = sinceLastUser(body);
    if (user.includes(LEVELS_NEWS_ASK))
      return results.length > 0
        ? { text: "The three notes are up." }
        : {
            calls: [
              note(LEVELS_QUICK_TITLE, "<p>The crew holds its copy until you read it.</p>", {
                high: true,
              }),
              note(LEVELS_BROKEN_TITLE, "<p>Uploads are refused. The crew is on it.</p>", {
                urgent: true,
              }),
              note(LEVELS_DOWN_TITLE, "<p>No order has gone through since 02:10.</p>", {
                priority: true,
              }),
            ],
          };
    if (!user.includes(LEVELS_RAISE_ASK)) return undefined;
    return (
      lookUpTask(LEVELS_RAISE_TASK, results, (task) => [
        { name: "update_task", args: { task, priority: 1 } },
      ]) ?? { text: "The docs theme goes next." }
    );
  };
