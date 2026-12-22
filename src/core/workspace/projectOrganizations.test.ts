import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openInMemoryDatabase } from "../storage/db";
import { ProjectStore } from "../storage/projectStore";
import { ProjectOrganizations } from "./projectOrganizations";
import { RepoRegistry } from "./repoRegistry";
import { seedProject } from "./seedProject";

/** Projects by name, each with its origin address, or none for one kept on this computer. */
function home(origins: Record<string, string | null>) {
  const db = openInMemoryDatabase();
  const root = scratchDir("infinitary-organizations-");
  for (const [name, origin] of Object.entries(origins))
    seedProject(db, { id: `repo-${name}`, name, path: join(root, name), origin });
  const projects = new ProjectStore(db);
  const state: { signedIn: string | null } = { signedIn: "Sam" };
  const organizations = new ProjectOrganizations({
    projects,
    repos: new RepoRegistry(db, root),
    signedInAs: () => state.signedIn,
  });
  const of = (name: string) => {
    const project = projects.list().find((each) => each.name === name);
    if (!project) throw new Error(`no project called ${name}`);
    return organizations.of(project.id);
  };
  return { of, state };
}

// Kun's change to row 10 of the design pass (INF-589): "Draw projects together
// by the GitHub owner in their address. No hand-made or nested groups, no
// Groups page, no GitHub owner lookup." The captain's earlier ask kept with it:
// a person's own account is none (docs/crew-orbits.md, "Project groups").
describe("the organization a project belongs to", () => {
  it("is the owner its address names, in either form and any case, read from the address alone", () => {
    const { of } = home({
      ledger: "git@github.com:acme-labs/ledger.git",
      radar: "https://github.com/Acme-Labs/radar",
      camera: "https://github.com/robin/camera",
      notes: null,
    });
    expect(of("ledger")).toEqual({ id: "github.com/acme-labs", name: "acme-labs" });
    expect(of("radar")).toEqual(of("ledger"));
    expect(of("camera")).toEqual({ id: "github.com/robin", name: "robin" });
    expect(of("notes")).toBeUndefined();
  });

  it("is none for the account the app is signed in as, and comes back when that sign-in goes", () => {
    const { of, state } = home({ diary: "git@github.com:sam/diary.git" });
    expect(of("diary")).toBeUndefined();

    state.signedIn = null;
    expect(of("diary")).toEqual({ id: "github.com/sam", name: "sam" });
  });
});
