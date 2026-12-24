/** What the phone's merge card (`POST merge-card`, tests/helpers/phoneHome.ts) carries beside its story. */

/** A cheaper writer than the model its task has since switched to, so the head and the writer chip differ. */
export const MERGE_WRITER = { model: "Sonnet 5.5", modelId: "anthropic/claude-sonnet-5-5" };

export const MERGE_AFTER_AND_RISK = {
  requiredActions: [
    {
      id: "harbour-notice",
      target: "Harbour office",
      title: "Post the new chart at the harbour office",
      consequence: "Skippers keep reading the old chart until it is posted.",
      whyOnlyYou: "The crew cannot reach the noticeboard inside the harbour office.",
      instructions: ["Print the new chart and pin it beside the old one."],
      criterion: "The new chart hangs at the harbour office.",
      prerequisites: [],
      completion: { kind: "manual" as const, label: "Posted" },
    },
  ],
  // INF-3149: the crew's own step shows on the phone too, after the captain's.
  afterMerge: [
    {
      title: "Continue: Send the new chart to the pilot boats",
      goal: "Every pilot boat carries the chart with the north entrance kept clear.",
    },
  ],
  risk: {
    declared: {
      blast: { level: "low" as const, why: "One chart layer" },
      behavior: {
        level: "medium" as const,
        why: "The north entrance reads as kept clear by default",
      },
      undo: { level: "low" as const, why: "Revert and done" },
      evidence: { level: "low" as const, why: "Shown on the chart at every tide" },
      sensitivity: { level: "low" as const, why: "None" },
      novelty: { level: "low" as const, why: "Edits the existing chart layer" },
      deps: { level: "low" as const, why: "Nothing added" },
    },
  },
};
