import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openInMemoryDatabase } from "../storage/db";
import { ProjectStore } from "../storage/projectStore";
import { ProjectIcons } from "./projectIcons";
import { RepoRegistry } from "./repoRegistry";
import { seedProject } from "./seedProject";

const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg"><script>steal()</script></svg>';
/** What the computer's picture reader draws from any picture it is handed. */
const DRAWN = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);

/** Two projects with repositories; `meter`'s holds a favicon and a readme. */
function home({ grouped = true } = {}) {
  const db = openInMemoryDatabase();
  const root = scratchDir("infinitary-icons-");
  const meter = join(root, "meter");
  mkdirSync(join(meter, "public"), { recursive: true });
  writeFileSync(join(meter, "public", "favicon.svg"), FAVICON);
  writeFileSync(join(meter, "README.md"), "# meter\n");
  seedProject(db, { id: "repo-meter", name: "meter", path: meter });
  seedProject(db, { id: "repo-shop", name: "shop", path: join(root, "shop") });
  const projects = new ProjectStore(db);
  const told: { name: string; folders: string[] }[][] = [];
  const icons = new ProjectIcons({
    projects,
    repos: new RepoRegistry(db, root),
    probe: async () => ({ ok: true, width: 256, height: 256, durationMs: 0, png: DRAWN }),
    changed: () => {},
    groups: {
      nameOf: () => {
        throw new Error("This home has no groups.");
      },
      changed: () => {},
    },
    shown: () => grouped,
    tell: (facts) => told.push(facts.projects.map(({ name, folders }) => ({ name, folders }))),
  });
  const id = (name: string) => projects.list().find((project) => project.name === name)!.id;
  const kept = () => {
    const hash = projects.icons.hashes().get(id("meter"));
    return hash ? icons.read(hash) : undefined;
  };
  return { icons, id, kept, told, root, meter };
}

// The captain: "Maybe the icon can be like project icons."; their approved plan
// (docs/crew-orbits.md, "Project suns"): a square PNG kept with the project,
// an SVG drawn to PNG when chosen so nothing in it runs.
describe("a project's icon", () => {
  it("keeps the drawn picture of a repository's SVG, never the file, and clears it", async () => {
    const { icons, id, kept } = home();

    await icons.set(id("meter"), { path: "public/favicon.svg" });
    expect(kept()).toEqual({ png: DRAWN.toString("base64") });

    await icons.set(id("meter"), null);
    expect(kept()).toBeUndefined();
  });

  it("refuses a file that is no picture and keeps the icon it had", async () => {
    const { icons, id, kept } = home();
    await icons.set(id("meter"), { path: "public/favicon.svg" });

    await expect(icons.set(id("meter"), { path: "README.md" })).rejects.toThrow(
      "An icon is a PNG, JPEG, WebP or SVG picture",
    );
    expect(kept()).toEqual({ png: DRAWN.toString("base64") });
  });

  it("asks the first mate once for each project that has none", async () => {
    const { icons, id, told, root } = home();
    await icons.set(id("meter"), { path: "public/favicon.svg" });

    icons.ask();
    icons.ask();

    expect(told).toEqual([[{ name: "shop", folders: [join(root, "shop")] }]]);
  });

  it("asks for no icon while the crew are not grouped by project", () => {
    const { icons, told } = home({ grouped: false });

    icons.ask();

    expect(told).toEqual([]);
  });
});
