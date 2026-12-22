import { z } from "zod";
import { type Said, said } from "./i18n/said";
import { KNOWLEDGE_SCOPE_MAX } from "./knowledge";
import { repoMoveTargetSchema } from "./repos";

/**
 * Project groups (docs/crew-orbits.md, "Project groups"): the projects whose
 * addresses name one GitHub owner, which Home draws together and a direction
 * can be kept for.
 */

/** The group Home draws a project's crew in: the board's fact, which the phones read too. */
export const projectGroupRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});
export type ProjectGroupRef = z.infer<typeof projectGroupRefSchema>;

/** A project an organization holds, kept until the project leaves it. */
const joinedSchema = z.object({
  id: z.string().min(1),
  organization: z.string().min(1),
  at: z.number(),
  /**
   * Only `confirmed` lets a rule's permission count for the project. `new`
   * waits for the person's answer, and `not-now` is the answer that leaves
   * the permissions out and asks no more.
   */
  state: z.enum(["new", "confirmed", "not-now"]),
});

export const projectGroupRecordSchema = z.object({
  /** The organization's id, such as `github.com/acme-labs`. */
  id: z.string().min(1),
  joined: z.array(joinedSchema),
});
export type ProjectGroupRecord = z.infer<typeof projectGroupRecordSchema>;
export const projectGroupRecordsSchema = z.array(projectGroupRecordSchema);

/** A rule kept for a group, as a person knows it: its title, or its words when it has none. */
export const groupRuleSchema = z.object({ id: z.string(), title: z.string() });
export type GroupRule = z.infer<typeof groupRuleSchema>;

/**
 * What a change does to one project's reading of some rules. `starts`: it
 * reads them, and any permission in them counts there. `starts-reading`: it
 * reads them, and no permission counts until the person confirms. `counts`:
 * it read them already, and any permission starts to count. `stops-counting`:
 * it goes on reading them, and no permission counts any more. `stops`: it no
 * longer reads them.
 */
export const RULE_SHIFTS = [
  "starts",
  "starts-reading",
  "counts",
  "stops-counting",
  "stops",
] as const;
export const ruleShiftSchema = z.object({
  /** The project, or the repository that moves between projects. */
  project: z.object({ id: z.string(), name: z.string() }),
  shift: z.enum(RULE_SHIFTS),
  rules: z.array(groupRuleSchema),
});
export type RuleShift = z.infer<typeof ruleShiftSchema>;

/** What a change would do, and the digest a save made on it carries. */
export const projectGroupPreviewSchema = z.object({
  shifts: z.array(ruleShiftSchema),
  digest: z.string(),
});
export type ProjectGroupPreview = z.infer<typeof projectGroupPreviewSchema>;

/** What asks who would read what: repositories moving between projects. */
export const projectGroupAskSchema = z.strictObject({
  move: z.strictObject({
    repoIds: z.array(z.string().min(1)).min(1).max(200),
    target: repoMoveTargetSchema,
  }),
});
export type ProjectGroupAsk = z.infer<typeof projectGroupAskSchema>;

/**
 * A standing direction kept for an organization (docs/knowledge.md,
 * "Collections and who reads them") is saved under `org:` and its id. One
 * saved under `group:`, for a group a person once made by hand, still reads
 * as a group's scope, so it stays out of every project as a removed group's
 * does. A project id is eight hex characters and the reserved scopes are
 * words, so neither prefix names any other scope.
 */
const GROUP_SCOPE = "group:";
const ORGANIZATION_SCOPE = "org:";

/** An organization's direction scope, or undefined when its id is too long for one. */
export function groupScope(id: string): string | undefined {
  const scope = `${ORGANIZATION_SCOPE}${id}`;
  return scope.length <= KNOWLEDGE_SCOPE_MAX ? scope : undefined;
}

/** The group id a direction scope names, or undefined for any other scope. */
export function scopeGroup(scope: string): string | undefined {
  const prefix = [GROUP_SCOPE, ORGANIZATION_SCOPE].find((each) => scope.startsWith(each));
  return prefix && scope.length > prefix.length ? scope.slice(prefix.length) : undefined;
}

/**
 * One project's shift as a person reads it before saying yes, on a card or
 * in Settings, above the list of its rules.
 */
export function ruleShiftSaid({ project, shift, rules }: RuleShift): Said {
  const fills = { project: project.name, count: rules.length };
  switch (shift) {
    case "starts":
      return said("projectsGroupShiftStarts", fills);
    case "starts-reading":
      return said("projectsGroupShiftStartsReading", fills);
    case "counts":
      return said("projectsGroupShiftCounts", fills);
    case "stops-counting":
      return said("projectsGroupShiftStopsCounting", fills);
    case "stops":
      return said("projectsGroupShiftStops", fills);
  }
}

// i18n-exempt: the activity trail's line and a refusal the first mate reads, like its sibling actions' words
const SHIFT_WORDS: Record<RuleShift["shift"], string> = {
  starts: "starts reading",
  "starts-reading": "starts reading, with no permission counting,",
  counts: "counts permissions in",
  "stops-counting": "no longer counts permissions in",
  stops: "stops reading",
};

/** Every project a change moves, and the rules it moves for it, in one line. */
export function shiftWords(shifts: readonly RuleShift[]): string {
  return shifts
    .map(
      ({ project, shift, rules }) =>
        `${project.name} ${SHIFT_WORDS[shift]} ${rules.map((rule) => `"${rule.title}"`).join(", ")}`,
    )
    .join("; ");
}
