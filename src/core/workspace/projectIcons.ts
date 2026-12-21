import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { iconGroupId, PROJECT_ICON_MAX_BYTES, projectIconTypeOf } from "@shared/projectIcon";
import type { WakeFacts } from "../orchestrator/wakes";
import type { MediaProbe } from "../pi/cardImages";
import type { ProjectStore } from "../storage/projectStore";
import type { RepoRegistry } from "./repoRegistry";

/** What an icon is chosen from: the bytes themselves, or a file on the first mate's computer. */
export type ProjectIconSource = { data: string } | { path: string };

/** The home's side of a project's and a project group's icon (docs/crew-orbits.md, "Project suns"). */
export class ProjectIcons {
  constructor(
    private readonly options: {
      projects: ProjectStore;
      repos: Pick<RepoRegistry, "get">;
      probe: MediaProbe | undefined;
      /** The board reads its projects again. */
      changed: () => void;
      /** The project groups: a group's name, refused when it is gone, and that its icon changed. */
      groups: { nameOf: (id: string) => string; changed: () => void };
      /** Whether the crew are grouped by project, so an icon would be seen on the home page. */
      shown: () => boolean;
      tell: (facts: Extract<WakeFacts, { kind: "project-icons" }>) => void;
    },
  ) {}

  read(hash: string): { png: string } | null {
    const png = this.options.projects.icons.read(hash);
    return png ? { png: png.toString("base64") } : null;
  }

  /** Set or clear the icon of the project, or the group (`groupIconKey`), that `key` names. */
  async set(
    key: string,
    source: ProjectIconSource | null,
  ): Promise<{ id: string; name: string; cleared: boolean; had?: boolean }> {
    const { icons } = this.options.projects;
    const group = iconGroupId(key);
    this.named(key);
    const icon = source && (await this.drawn(key, source));
    // Drawing takes a while, and one deleted meanwhile keeps no icon.
    const named = this.named(key);
    const had = icons.hashes().has(key);
    icons.set(key, icon);
    if (group === undefined) this.options.changed();
    else this.options.groups.changed();
    return { ...named, cleared: icon === null, ...(group === undefined ? {} : { had }) };
  }

  private named(key: string): { id: string; name: string } {
    const group = iconGroupId(key);
    if (group !== undefined) return { id: group, name: this.options.groups.nameOf(group) };
    const project = this.options.projects.get(key);
    if (!project || project.kind !== "repo" || project.archivedAt !== null)
      throw new Error("Only a project on your list takes an icon.");
    return { id: project.id, name: project.name };
  }

  private async drawn(
    key: string,
    source: ProjectIconSource,
  ): Promise<{ hash: string; png: Buffer }> {
    const bytes =
      "data" in source
        ? Buffer.from(source.data, "base64")
        : await this.fileBytes(key, source.path);
    const png = await this.draw(bytes);
    return { hash: createHash("sha256").update(png).digest("hex"), png };
  }

  /**
   * Ask the first mate, once per project, to set the icon of each project
   * that has none, while the icons would be seen.
   */
  ask(): void {
    if (!this.options.shown()) return;
    const { icons } = this.options.projects;
    const have = icons.hashes();
    const asked = icons.asked();
    const projects = this.options.projects
      .list()
      .filter((project) => project.kind === "repo" && project.archivedAt === null)
      .filter((project) => !have.has(project.id) && !asked.has(project.id))
      .flatMap((project) => {
        const folders = this.folders(project.id);
        return folders.length > 0 ? [{ id: project.id, name: project.name, folders }] : [];
      });
    if (projects.length === 0) return;
    for (const project of projects) icons.markAsked(project.id);
    this.options.tell({ kind: "project-icons", projects });
  }

  /** A project's own repository folders; none for the personal workspace's. */
  private folders(projectId: string): string[] {
    return this.options.projects.repositoriesOf(projectId).flatMap((member) => {
      const repo = this.options.repos.get(member.id);
      return repo && repo.kind === "project" ? [repo.path] : [];
    });
  }

  /**
   * A path as given when absolute, else the first repository folder that holds
   * it. A group has no repository of its own, so its picture takes a whole path.
   */
  private async fileBytes(key: string, path: string): Promise<Buffer> {
    const group = iconGroupId(key) !== undefined;
    if (group && !isAbsolute(path))
      throw new Error("A group has no repository. Give the whole path of a picture.");
    const tried = group ? [] : this.folders(key).map((folder) => resolve(folder, path));
    for (const each of tried.length > 0 ? tried : [resolve(path)]) {
      const file = await realpath(each).catch(() => null);
      if (!file) continue;
      const stat = await lstat(file);
      if (!stat.isFile()) continue;
      if (stat.size > PROJECT_ICON_MAX_BYTES) break;
      return readFile(file);
    }
    throw new Error(
      `No picture of at most ${PROJECT_ICON_MAX_BYTES / 1024 / 1024} MB at ${path}. Give ${group ? "" : "a path in the project's repository, or "}the whole path of an attached picture.`,
    );
  }

  private async draw(bytes: Buffer): Promise<Buffer> {
    const contentType = bytes.length <= PROJECT_ICON_MAX_BYTES ? projectIconTypeOf(bytes) : null;
    if (!contentType)
      throw new Error(
        `An icon is a PNG, JPEG, WebP or SVG picture of at most ${PROJECT_ICON_MAX_BYTES / 1024 / 1024} MB.`,
      );
    if (!this.options.probe) throw new Error("This computer cannot read pictures.");
    const drawn = await this.options.probe({ bytes, contentType });
    if (!drawn.ok || !drawn.png)
      throw new Error(`The icon was not set: ${drawn.ok ? "no picture was drawn" : drawn.reason}.`);
    return drawn.png;
  }
}
