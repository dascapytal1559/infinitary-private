import { z } from "zod";
import { type Said, said } from "./i18n/said";
import { KNOWLEDGE_SCOPE_MAX, knowledgeDirectionHeardSchema } from "./knowledge";
import { repoMoveTargetSchema } from "./repos";

/**
 * Project groups (docs/crew-orbits.md, "Project groups"): saved collections
 * the person makes. A group holds projects added by hand, GitHub
 * organizations, each a shortcut for all its projects and later ones, and
 * other groups, whose projects are its own too.
 */

/** The longest a group's name may be, characters. */
export const PROJECT_GROUP_NAME_MAX = 64;

/** The group Home draws a project's crew in: the board's fact, which the phones read too. */
export const projectGroupRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** The content hash of the group's icon, read through `inf:projects:icon`; absent while it has none. */
  icon: z.string().optional(),
});
export type ProjectGroupRef = z.infer<typeof projectGroupRefSchema>;

/** A project an organization brought into a group, kept until the group stops holding it. */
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
  /**
   * A group carried over from an organization keeps that organization's id,
   * such as `github.com/acme-labs`; one made by hand has a short id with no
   * slash, so the two never clash and `groupScope` tells them apart.
   */
  id: z.string().min(1),
  name: z.string().min(1),
  projects: z.array(z.object({ id: z.string().min(1), at: z.number() })),
  organizations: z.array(z.string().min(1)),
  groups: z.array(z.string().min(1)),
  joined: z.array(joinedSchema),
});
export type ProjectGroupRecord = z.infer<typeof projectGroupRecordSchema>;
export const projectGroupRecordsSchema = z.array(projectGroupRecordSchema);

const memberIds = z.array(z.string().trim().min(1).max(200));
const lists = {
  /** Projects added by hand, by id or task key. */
  projects: memberIds.optional(),
  /** Organizations, by id. */
  organizations: memberIds.optional(),
  /** Groups inside this one, by id. */
  groups: memberIds.optional(),
};
const groupName = z.string().trim().min(1).max(PROJECT_GROUP_NAME_MAX);
const groupId = z.string().trim().min(1).max(200);

/** One change to the groups. A list it carries replaces that list whole, and one it leaves out stays. */
export const projectGroupChangeSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add"), name: groupName, ...lists }),
  z.strictObject({ op: z.literal("change"), id: groupId, name: groupName.optional(), ...lists }),
  z.strictObject({ op: z.literal("remove"), id: groupId }),
]);
export type ProjectGroupChange = z.infer<typeof projectGroupChangeSchema>;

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

/** What asks who would read what: a change to the groups, or repositories moving between projects. */
export const projectGroupAskSchema = z.union([
  z.strictObject({ change: projectGroupChangeSchema }),
  z.strictObject({
    move: z.strictObject({
      repoIds: z.array(z.string().min(1)).min(1).max(200),
      target: repoMoveTargetSchema,
    }),
  }),
]);
export type ProjectGroupAsk = z.infer<typeof projectGroupAskSchema>;

/** What a change carries beside itself: the digest of what the window showed, and where the person's words were heard. */
export const projectGroupAuthoritySchema = z.strictObject({
  shown: z.string().min(1).max(200).optional(),
  /** The host alone sets it (`heardFromActor`); one a request claims is dropped. */
  heard: knowledgeDirectionHeardSchema.optional(),
});
export type ProjectGroupAuthority = z.infer<typeof projectGroupAuthoritySchema>;

export const projectGroupChangedSchema = z.object({
  op: z.enum(["add", "change", "remove"]),
  id: z.string(),
  name: z.string(),
  /** The name before, when this change renamed the group. */
  was: z.string().optional(),
  shifts: z.array(ruleShiftSchema),
});
export type ProjectGroupChanged = z.infer<typeof projectGroupChangedSchema>;

const memberSchema = z.object({
  /** The project's id. */
  id: z.string(),
  /** How it is in the group: by hand, through an organization, or only through a group inside. */
  through: z.enum(["hand", "organization", "group"]),
  /** Whether a rule's permission counts for it here (`joinedSchema`). */
  counts: z.boolean(),
  /** It is no longer in the organization that brought it, and waits for the person's answer. */
  left: z.literal(true).optional(),
});
export const projectGroupViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  projects: z.array(z.string()),
  organizations: z.array(z.string()),
  groups: z.array(z.string()),
  members: z.array(memberSchema),
  /** The rules kept for this group itself, never those of a group around it. */
  rules: z.array(groupRuleSchema),
  /** The scope a rule for this group is saved under; absent when its id is too long for one. */
  scope: z.string().optional(),
  /** The content hash of its icon, as `projectGroupRefSchema` carries it. */
  icon: z.string().optional(),
});
export type ProjectGroupView = z.infer<typeof projectGroupViewSchema>;

/** Every group, and what one may hold. */
export const projectGroupsViewSchema = z.object({
  groups: z.array(projectGroupViewSchema),
  organizations: z.array(
    z.object({ id: z.string(), name: z.string(), projects: z.array(z.string()) }),
  ),
  projects: z.array(z.object({ id: z.string(), key: z.string(), name: z.string() })),
});
export type ProjectGroupsView = z.infer<typeof projectGroupsViewSchema>;

/**
 * A standing direction kept for a group (docs/knowledge.md, "Collections and
 * who reads them") is saved under its group's id, never its name, so a
 * renamed group keeps its directions. A group carried over from an
 * organization keeps the `org:` scope its directions were saved under, so
 * none is rewritten. A project id is eight hex characters and the reserved
 * scopes are words, so neither prefix names any other scope.
 */
const GROUP_SCOPE = "group:";
const ORGANIZATION_SCOPE = "org:";

/** A group's direction scope, or undefined when its id is too long for one. */
export function groupScope(id: string): string | undefined {
  const scope = `${id.includes("/") ? ORGANIZATION_SCOPE : GROUP_SCOPE}${id}`;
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

/** The Activity line a group change leaves: what it did, and every rule it moved. */
export function groupChangeWords({ op, name, was, shifts }: ProjectGroupChanged): string {
  // i18n-exempt: the activity trail's line, like its sibling actions' words
  const did =
    op === "add"
      ? `Made project group ${name}`
      : op === "remove"
        ? `Removed project group ${name}`
        : was
          ? `Renamed project group ${was} to ${name}`
          : `Changed project group ${name}`;
  return shifts.length ? `${did}: ${shiftWords(shifts)}` : did;
}
