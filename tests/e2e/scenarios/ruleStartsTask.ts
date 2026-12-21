import { NOTICE_WORDS } from "../../../src/core/orchestrator/noticeWakes";
import type { Scenario } from "../mockProvider";
import { providerMessages, sinceLastUser } from "../providerRequest";

/**
 * Hermetic replay for a rule that starts a task (docs/automation.md, "A rule
 * that starts a task"), not a claim that a live model obeys: the crewmate of
 * a task started from `ALERT_WORDS` answers each message in a line, and the
 * first mate answers a run of an automation in one. `seen` keeps the words
 * each was served, for the journey to read.
 */
export const ALERT_RULE = "Order alerts";
export const ALERT_WORDS = "Find the cause of this alert. Say what you found.";

export type RuleStartsSeen = {
  /** Each crewmate turn: its task, by the id on its goal's first line, and the words it was handed. */
  crew: { event: string; words: string }[];
  /** Each run of an automation the first mate was woken with. */
  firstmate: string[];
};

const FIRSTMATE_RUN = /\[fm-op\] scheduled by automation /;

export function ruleStartsTask(seen: RuleStartsSeen): Scenario {
  return () =>
    ({ body, isFirstmate, wantsStream }) => {
      if (!wantsStream) return undefined;
      const { user, results } = sinceLastUser(body);
      if (results.length > 0) return undefined;
      if (isFirstmate) {
        if (!FIRSTMATE_RUN.test(user)) return undefined;
        seen.firstmate.push(user);
        return { text: "Read it." };
      }
      const brief = providerMessages(body)[0]?.text ?? "";
      const event = /^Goal: Event id: (\S+)$/m.exec(brief)?.[1];
      if (!event || !brief.includes(ALERT_WORDS)) return undefined;
      seen.crew.push({ event, words: user });
      return { text: "The database is out of connections." };
    };
}

/** The first mate's line when an event's task could not start, up to its reason. */
export function notStartedWords(rule: { id: string; name: string }): string {
  const [before] = NOTICE_WORDS.scheduled(
    {
      kind: "scheduled",
      prompt: "",
      catchUp: false,
      rule,
      events: { integration: "", label: "", count: 1 },
      notStarted: "",
    },
    { ways: [], text: "" },
  ).split(":");
  if (!before) throw new Error("the wake names no rule");
  return before;
}
