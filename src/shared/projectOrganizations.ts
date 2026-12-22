/**
 * The GitHub owner a project belongs to where it lives: the owner in its
 * origin address, when that is not the person's own account. Home draws the
 * projects of one owner together, and a direction can be kept for them
 * (docs/crew-orbits.md, "Project groups").
 */
export type ProjectOrganization = {
  /** The host and the owner, lower case, such as `github.com/acme-labs`. */
  id: string;
  /** The owner's name as the address spells it. */
  name: string;
};
