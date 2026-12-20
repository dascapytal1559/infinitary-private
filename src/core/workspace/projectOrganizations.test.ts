import { join } from "node:path";
import type { OwnerRecords } from "@shared/projectOrganizations";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openInMemoryDatabase } from "../storage/db";
import { ProjectStore } from "../storage/projectStore";
import { SettingsStore } from "../storage/settingsStore";
import { ProjectOrganizations } from "./projectOrganizations";
import { RepoRegistry } from "./repoRegistry";
import { seedProject } from "./seedProject";

/** What GitHub answers about each owner, trimmed to the fields that say who it is. */
const GITHUB: Record<string, string> = {
  "/users/acme-labs": '{"login":"Acme-Labs","id":9919,"type":"Organization"}',
  "/users/robin": '{"login":"robin","id":583231,"type":"User"}',
};

/** Projects by name, each with its origin address, or none for one kept on this computer. */
function home(origins: Record<string, string | null>, { signedIn = true } = {}) {
  const db = openInMemoryDatabase();
  const root = scratchDir("infinitary-organizations-");
  for (const [name, origin] of Object.entries(origins))
    seedProject(db, { id: `repo-${name}`, name, path: join(root, name), origin });
  const projects = new ProjectStore(db);
  const settings = new SettingsStore(db);
  const asked: string[] = [];
  const state = { signedIn, told: 0 };
  const organizations = new ProjectOrganizations({
    projects,
    repos: new RepoRegistry(db, root),
    store: settings,
    signedInAs: () => (state.signedIn ? "Sam" : null),
    reads: () =>
      state.signedIn
        ? async (path) => {
            // GitHub answers an owner's name in any case.
            const owner = path.toLowerCase();
            asked.push(owner);
            return { status: 200, body: GITHUB[owner] ?? '{"message":"Not Found"}' };
          }
        : null,
    changed: () => {
      state.told++;
    },
  });
  const of = (name: string) => {
    const project = projects.list().find((each) => each.name === name);
    if (!project) throw new Error(`no project called ${name}`);
    return organizations.of(project.id);
  };
  return {
    organizations,
    of,
    asked,
    state,
    records: (): OwnerRecords => settings.getProjectOwners(),
  };
}

// The captain: "I guess this is also reflected in GitHub as ... the
// organization. Maybe that's an easy way to do that for now." Their accepted
// plan (docs/crew-orbits.md, "Organization groups"): the owner in a project's
// address names its organization, and a person's own account makes no group.
describe("the organization a project belongs to", () => {
  it("is the owner both address forms name, when GitHub calls it an organization", async () => {
    const { organizations, of, asked } = home({
      ledger: "git@github.com:acme-labs/ledger.git",
      radar: "https://github.com/Acme-Labs/radar",
      diary: "git@github.com:sam/diary.git",
      camera: "https://github.com/robin/camera",
      lens: "https://github.com/robin/lens",
      notes: null,
    });
    expect(of("ledger")).toBeUndefined();

    await organizations.read();
    expect(of("ledger")).toEqual({ id: "github.com/acme-labs", name: "Acme-Labs" });
    expect(of("radar")).toEqual(of("ledger"));
    expect(of("diary")).toBeUndefined();
    expect([of("camera"), of("lens")]).toEqual([undefined, undefined]);
    expect(of("notes")).toBeUndefined();

    // The person's own account, `sam`, is known from the sign-in, so GitHub is never asked about it.
    await organizations.read();
    expect(asked.sort()).toEqual(["/users/acme-labs", "/users/robin"]);
  });

  it("is read once the sign-in is back, after a start without one", async () => {
    const { organizations, of, state } = home(
      { ledger: "git@github.com:acme-labs/ledger.git" },
      { signedIn: false },
    );
    await organizations.read();
    expect(of("ledger")).toBeUndefined();
    expect(state.told).toBe(0);

    state.signedIn = true;
    await organizations.read();
    expect(of("ledger")?.name).toBe("Acme-Labs");
    expect(state.told).toBe(1);
  });

  it("stays unknown, and is asked about again, when GitHub does not know the owner", async () => {
    const { organizations, of, asked, records } = home({
      gone: "git@github.com:renamed-away/gone.git",
    });
    await organizations.read();
    await organizations.read();
    expect(of("gone")).toBeUndefined();
    expect(records()).toEqual({});
    expect(asked).toEqual(["/users/renamed-away", "/users/renamed-away"]);
  });

  it("takes a given name on every project of it, and gives the owner's name back", async () => {
    const { organizations, of } = home({
      ledger: "git@github.com:acme-labs/ledger.git",
      radar: "git@github.com:acme-labs/radar.git",
    });
    await organizations.read();
    const id = "github.com/acme-labs";
    expect(organizations.name(id, "Acme Research")).toEqual({
      id,
      name: "Acme Research",
      was: "Acme-Labs",
    });
    expect([of("ledger")?.name, of("radar")?.name]).toEqual(["Acme Research", "Acme Research"]);

    organizations.name(id, null);
    expect(of("ledger")?.name).toBe("Acme-Labs");
    expect(() => organizations.name("github.com/sam", "Sam")).toThrow(
      "No project on your list belongs to that organization.",
    );
  });
});
