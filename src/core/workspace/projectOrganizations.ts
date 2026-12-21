import { forgeOf, GITHUB_COM } from "@shared/forge";
import type { OwnerRecords, ProjectOrganization } from "@shared/projectOrganizations";
import { z } from "zod";
import type { ProjectStore } from "../storage/projectStore";
import type { RepoRegistry } from "./repoRegistry";

/** What GitHub's `GET /users/{owner}` says of an owner. */
const ownerAnswerSchema = z.object({ type: z.string(), login: z.string().min(1) });
const KINDS: Partial<Record<string, OwnerRecords[string]["kind"]>> = {
  Organization: "organization",
  User: "person",
};

type Owner = { id: string; host: string; login: string };

/**
 * Which organization each project belongs to, which a project group takes as
 * a shortcut for all of them (docs/crew-orbits.md, "Project groups"). The app's own sign-in says which owner is the
 * person's own account, which is no organization. An address cannot say
 * whether any other owner is an organization or a person, so each of those is
 * looked up once where the project lives and the answer is kept; until then
 * its projects stand alone.
 */
export class ProjectOrganizations {
  private reading: Promise<void> | null = null;

  constructor(
    private readonly options: {
      projects: Pick<ProjectStore, "list" | "repositoriesOf">;
      repos: Pick<RepoRegistry, "get">;
      store: {
        getProjectOwners(): OwnerRecords;
        setProjectOwners(records: OwnerRecords): void;
      };
      /** Who the app's sign-in on a GitHub host is. */
      signedInAs: (host: string) => string | null;
      /** Reads a GitHub host's API with the app's sign-in there; null while it has none that works. */
      reads: (host: string) => ((path: string) => Promise<{ status: number; body: string }>) | null;
      /** An owner is now known to be an organization, so the groups that hold it read again. */
      changed: () => void;
    },
  ) {}

  /** The project's organization: that of its first repository. */
  of(projectId: string): ProjectOrganization | undefined {
    const first = this.options.projects.repositoriesOf(projectId)[0];
    return first && this.ofRepository(first.id);
  }

  ofRepository(repoId: string): ProjectOrganization | undefined {
    const owner = this.ownerOf(repoId);
    const record = owner && this.options.store.getProjectOwners()[owner.id];
    if (!owner || record?.kind !== "organization") return undefined;
    return { id: owner.id, name: record.login };
  }

  /** An organization's own name, as the host spells it. */
  loginOf(id: string): string | undefined {
    const record = this.options.store.getProjectOwners()[id];
    return record?.kind === "organization" ? record.login : undefined;
  }

  /** Look up the owners not known yet; calls that overlap share one read. */
  read(): Promise<void> {
    this.reading ??= this.lookUp().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async lookUp(): Promise<void> {
    const owners = new Map<string, Owner>();
    for (const project of this.options.projects.list()) {
      const first =
        project.archivedAt === null
          ? this.options.projects.repositoriesOf(project.id)[0]
          : undefined;
      const owner = first && this.ownerOf(first.id);
      if (owner) owners.set(owner.id, owner);
    }
    for (const owner of owners.values()) {
      if (this.options.store.getProjectOwners()[owner.id]) continue;
      if (this.options.signedInAs(owner.host)?.toLowerCase() === owner.login.toLowerCase())
        continue;
      const get = this.options.reads(owner.host);
      if (!get) continue;
      let kind: OwnerRecords[string]["kind"] | null;
      let login: string;
      try {
        const { body } = await get(`/users/${encodeURIComponent(owner.login)}`);
        const answer = ownerAnswerSchema.parse(JSON.parse(body));
        kind = KINDS[answer.type] ?? null;
        login = answer.login;
      } catch (error) {
        console.warn("[projects] a project's owner could not be read:", error);
        continue;
      }
      // Any other kind of owner says nothing about a group, so a later read asks again.
      if (!kind) continue;
      this.options.store.setProjectOwners({
        ...this.options.store.getProjectOwners(),
        [owner.id]: { kind, login },
      });
      if (kind === "organization") this.options.changed();
    }
  }

  private ownerOf(repoId: string): Owner | undefined {
    const repo = this.options.repos.get(repoId);
    if (repo?.kind !== "project" || repo.host?.kind !== "github") return undefined;
    const login = forgeOf(repo.origin).owner;
    const host = repo.host.name ?? GITHUB_COM;
    return login ? { id: `${host}/${login}`.toLowerCase(), host, login } : undefined;
  }
}
