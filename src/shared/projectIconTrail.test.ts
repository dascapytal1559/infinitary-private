import { describe, expect, it } from "vitest";
import { ACTIONS } from "./actions";
import type { ProjectView } from "./tasks";

const ICON_HASH = "3f9a1c0e5b7d2a8c4e6f1b3d5a7c9e0f2b4d6a8c1e3f5b7d9a0c2e4f6b8d1a3c";

/** The home page's projects as `inf:projects:list` reads them, `meter` with or without its sun. */
function projects(meterIcon: boolean): ProjectView[] {
  return [
    {
      id: "prj-meter",
      key: "MET",
      name: "meter",
      archived: false,
      repo: {
        id: "repo-meter",
        name: "meter",
        delivery: "direct-pr",
        autonomy: false,
        kind: "project",
      },
      ...(meterIcon ? { icon: ICON_HASH } : {}),
    },
    {
      id: "prj-shop",
      key: "SHOP",
      name: "shop",
      archived: false,
      repo: {
        id: "repo-shop",
        name: "shop",
        delivery: "direct-pr",
        autonomy: false,
        kind: "project",
      },
      icon: ICON_HASH,
    },
  ] as unknown as ProjectView[];
}

/** The Activity line a project-icon act leaves: its trail worded by `done`, or none. */
function lineOf(file: string | null, hadIcon: boolean): string | null {
  const args = ["prj-meter", file === null ? null : { path: file }];
  const answer = { id: "prj-meter", name: "meter", cleared: file === null };
  const said = ACTIONS["project-icon"].trailOf?.(args, answer, projects(hadIcon));
  return said ? ACTIONS["project-icon"].done(said) : null;
}

// #1325's guard: an Activity line is worded only from keys its value holds. The projects list
// this line reads holds no name or cleared, so its trail is the answer naming the project the
// act changed, and an unchanged value leaves no line (primitives/app-actions.md, "Operations
// and lifecycle").
describe("the Activity line a project's icon leaves", () => {
  it("names the project whose icon was set or cleared", () => {
    expect(lineOf("public/favicon.svg", false)).toBe("Set the icon of meter");
    expect(lineOf(null, true)).toBe("Cleared the icon of meter");
  });

  it("writes none when whether the project has an icon did not change", () => {
    expect(lineOf("public/favicon.svg", true)).toBeNull();
    expect(lineOf(null, false)).toBeNull();
  });
});
