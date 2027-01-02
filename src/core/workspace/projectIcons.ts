import { resolve } from "node:path";
import type { MediaProbe } from "../pi/cardImages";
import type { ProjectStore } from "../storage/projectStore";
import { drawIconPicture, largestPicture, pictureFile } from "./iconPicture";
import type { RepoRegistry } from "./repoRegistry";

/** What an icon is chosen from: the bytes themselves, or a file on the first mate's computer. */
export type ProjectIconSource = { data: string } | { path: string };

/** The home's side of a project's icon (docs/crew-orbits.md, "Project suns"). */
export class ProjectIcons {
  constructor(
    private readonly options: {
      projects: ProjectStore;
      repos: Pick<RepoRegistry, "get">;
      probe: MediaProbe | undefined;
      /** The board reads its projects again. */
      changed: () => void;
    },
  ) {}

  read(hash: string): { png: string } | null {
    const png = this.options.projects.icons.read(hash);
    return png ? { png: png.toString("base64") } : null;
  }

  async set(
    projectId: string,
    source: ProjectIconSource | null,
  ): Promise<{ id: string; name: string; cleared: boolean }> {
    const project = this.options.projects.get(projectId);
    if (!project || project.kind !== "repo" || project.archivedAt !== null)
      throw new Error("Only a project on your list takes an icon.");
    const named = { id: project.id, name: project.name };
    if (source === null) {
      this.options.projects.icons.set(projectId, null);
      this.options.changed();
      return { ...named, cleared: true };
    }
    const bytes =
      "data" in source
        ? Buffer.from(source.data, "base64")
        : await this.fileBytes(projectId, source.path);
    const icon = await drawIconPicture(bytes, this.options.probe, "icon");
    this.options.projects.icons.set(projectId, icon);
    this.options.changed();
    return { ...named, cleared: false };
  }

  /** A project's own repository folders; none for the personal workspace's. */
  private folders(projectId: string): string[] {
    return this.options.projects.repositoriesOf(projectId).flatMap((member) => {
      const repo = this.options.repos.get(member.id);
      return repo && repo.kind === "project" ? [repo.path] : [];
    });
  }

  /** A path as given when absolute, else the first repository folder that holds it. */
  private async fileBytes(projectId: string, path: string): Promise<Buffer> {
    const tried = this.folders(projectId).map((folder) => resolve(folder, path));
    const bytes = await pictureFile(tried.length > 0 ? tried : [resolve(path)]);
    if (bytes) return bytes;
    throw new Error(
      `No picture of at most ${largestPicture()} at ${path}. Give a path in the project's repository, or the whole path of an attached picture.`,
    );
  }
}
