import { z } from "zod";
import { KNOWLEDGE_SCOPE_MAX } from "./knowledge";

/**
 * The organization a project belongs to where it lives
 * (docs/crew-orbits.md, "Organization groups"): the owner in its origin
 * address, once the host said that owner is an organization and not a person.
 */

/** The longest an organization's own name may be, characters. */
export const ORGANIZATION_NAME_MAX = 64;

export const projectOrganizationSchema = z.object({
  /** The host and the owner, lower case, such as `github.com/acme-labs`. */
  id: z.string().min(1),
  /** The name the person gave it, else the owner's as the host spells it. */
  name: z.string().min(1),
});
export type ProjectOrganization = z.infer<typeof projectOrganizationSchema>;

/** What the host answered about each owner, by organization id, and the name the person gave it. */
export const ownerRecordsSchema = z.record(
  z.string(),
  z.object({
    kind: z.enum(["organization", "person"]),
    login: z.string().min(1),
    name: z.string().min(1).optional(),
  }),
);
export type OwnerRecords = z.infer<typeof ownerRecordsSchema>;

/** Each organization the listed projects belong to, with those projects, in the list's order. */
export function organizationsIn(
  projects: readonly { name: string; archived: boolean; organization?: ProjectOrganization }[],
): (ProjectOrganization & { projects: string[] })[] {
  const found = new Map<string, ProjectOrganization & { projects: string[] }>();
  for (const { name, archived, organization } of projects) {
    if (!organization || archived) continue;
    const entry = found.get(organization.id) ?? { ...organization, projects: [] };
    entry.projects.push(name);
    found.set(organization.id, entry);
  }
  return [...found.values()];
}

/**
 * A standing direction kept for one organization (docs/knowledge.md, "Who
 * reads a direction") is saved under this scope: the organization's id, its
 * host and GitHub owner, and never its name, so a renamed group keeps its
 * directions. A project id is eight hex characters and the reserved scopes
 * are words, so the prefix names no other scope.
 */
const ORGANIZATION_SCOPE = "org:";

/** An organization's direction scope, or undefined when its id is too long for one. */
export function organizationScope(id: string): string | undefined {
  const scope = `${ORGANIZATION_SCOPE}${id}`;
  return scope.length <= KNOWLEDGE_SCOPE_MAX ? scope : undefined;
}

/** The organization id a direction scope names, or undefined for any other scope. */
export function scopeOrganization(scope: string): string | undefined {
  return scope.startsWith(ORGANIZATION_SCOPE) && scope.length > ORGANIZATION_SCOPE.length
    ? scope.slice(ORGANIZATION_SCOPE.length)
    : undefined;
}
