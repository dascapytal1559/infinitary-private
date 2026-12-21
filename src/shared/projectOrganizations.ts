import { z } from "zod";

/**
 * The organization a project belongs to where it lives: the owner in its
 * origin address, once the host said that owner is an organization and not a
 * person. A project group takes one as a shortcut for all its projects
 * (docs/crew-orbits.md, "Project groups").
 */
export type ProjectOrganization = {
  /** The host and the owner, lower case, such as `github.com/acme-labs`. */
  id: string;
  /** The owner's name as the host spells it. */
  name: string;
};

/**
 * What the host answered about each owner, by organization id. `name` is what
 * the person called an organization before groups were made by hand; only the
 * carry-over into groups reads it (`ProjectGroups.carry`).
 */
export const ownerRecordsSchema = z.record(
  z.string(),
  z.object({
    kind: z.enum(["organization", "person"]),
    login: z.string().min(1),
    name: z.string().min(1).optional(),
  }),
);
export type OwnerRecords = z.infer<typeof ownerRecordsSchema>;
