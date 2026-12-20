import { z } from "zod";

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
