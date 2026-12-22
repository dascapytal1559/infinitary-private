import { forgeOf, GITHUB_COM } from "@shared/forge";
import type { ProjectOrganization } from "@shared/projectOrganizations";
import type { ProjectStore } from "../storage/projectStore";
import type { RepoRegistry } from "./repoRegistry";

/**
 * Which GitHub owner each project belongs to (docs/crew-orbits.md, "Project
 * groups"): the owner its first repository's address names, read from the
 * address alone. The owner the app's sign-in there is, the person's own
 * account, is none, so their own projects stand alone. GitHub reads an owner's
 * name in any case, so it is named in lower case, one name however each
 * address spells it.
 */
export class ProjectOrganizations {
  constructor(
    private readonly options: {
      projects: Pick<ProjectStore, "repositoriesOf">;
      repos: Pick<RepoRegistry, "get">;
      /** Who the app's sign-in on a GitHub host is. */
      signedInAs: (host: string) => string | null;
    },
  ) {}

  /** The project's organization: that of its first repository. */
  of(projectId: string): ProjectOrganization | undefined {
    const first = this.options.projects.repositoriesOf(projectId)[0];
    return first && this.ofRepository(first.id);
  }

  ofRepository(repoId: string): ProjectOrganization | undefined {
    const repo = this.options.repos.get(repoId);
    if (repo?.kind !== "project" || repo.host?.kind !== "github") return undefined;
    const login = forgeOf(repo.origin).owner;
    const host = repo.host.name ?? GITHUB_COM;
    const owner = login?.toLowerCase();
    if (!owner || this.options.signedInAs(host)?.toLowerCase() === owner) return undefined;
    return { id: `${host.toLowerCase()}/${owner}`, name: owner };
  }
}
