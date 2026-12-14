import type { Scenario, ScenarioAnswer } from "../mockProvider";
import { indexTaskId, sinceLastUser } from "../providerRequest";

/**
 * The first mate writes a task's short title as it starts the work, and a new
 * one with a new title (docs/task-record.md, "A task's short title"). Each ask
 * is the captain's, and its answer the one call the served tools describe.
 */
export const SHORT_TITLE_START_ASK = "write the setup guide for new contributors";
export const SHORT_TITLE_START = {
  title: "Write the setup guide for new contributors",
  shortTitle: "Setup guide",
};
export const SHORT_TITLE_CHANGE_ASK = "make that the release checklist instead";
export const SHORT_TITLE_CHANGE = {
  title: "Write the release checklist for maintainers",
  shortTitle: "Release checklist",
};

function shortTitlesMove(body: string): ScenarioAnswer | undefined {
  const { user, results } = sinceLastUser(body);
  if (!user.includes("[user]")) return undefined;
  const ask = user.slice(user.lastIndexOf("[user]"));
  if (ask.includes(SHORT_TITLE_START_ASK)) {
    if (results.length > 0) return { text: "Started it." };
    return {
      calls: [
        {
          name: "spawn_crewmate",
          args: {
            title: SHORT_TITLE_START.title,
            short_title: SHORT_TITLE_START.shortTitle,
            goal: "A new contributor can set the project up from the guide alone.",
            user_words: SHORT_TITLE_START_ASK,
          },
        },
      ],
    };
  }
  if (ask.includes(SHORT_TITLE_CHANGE_ASK)) {
    if (results.length > 0) return { text: "It is the release checklist now." };
    return {
      calls: [
        {
          name: "update_task",
          args: {
            task: indexTaskId(body, SHORT_TITLE_START.title) ?? "missing",
            title: SHORT_TITLE_CHANGE.title,
            short_title: SHORT_TITLE_CHANGE.shortTitle,
          },
        },
      ],
    };
  }
  return undefined;
}

export const shortTitles: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream }) =>
    isFirstmate && wantsStream ? shortTitlesMove(body) : undefined;
