import { describe, expect, it } from "vitest";
import { refuseForOlderHome } from "./olderHomeRefusals";

// A view paired with a home from before the fork's project icons, project
// groups and automations that start a task refuses each change in its own
// words (FORK.md, "Project suns", "Organization groups" and "A rule that
// starts a task by itself"). Requests are shaped as a Settings window sends them.
const SET_ICON = ["repo_infinitary", { path: "/Users/sam/Pictures/infinitary.png" }];
const GROUP_PREVIEW = [{ move: { repoIds: ["repo_infinitary"], target: "proj_website" } }];
const STARTS_TASK = [
  {
    name: "Error rate alert",
    prompt: "Look into the error rate.",
    startTask: {
      constraints: [{ kind: "read-only" }, { kind: "free", text: "Name the file." }],
      priority: 0,
    },
  },
];
const WAKES_FIRST_MATE = [{ name: "Morning summary", prompt: "Summarize what changed." }];

describe("a view whose home lacks the fork's change", () => {
  it("refuses a project's icon", () => {
    expect(() => refuseForOlderHome("inf:projects:set-icon", SET_ICON, [])).toThrow(
      "Update Infinitary on the computer where your first mate lives before changing a project's icon here.",
    );
  });

  it("refuses moving repositories between project groups", () => {
    expect(() => refuseForOlderHome("inf:projects:groups:preview", GROUP_PREVIEW, null)).toThrow(
      "Update Infinitary on the computer where your first mate lives before changing project groups here.",
    );
  });

  it("refuses an automation that starts a task, and saves one that wakes the first mate", () => {
    expect(() => refuseForOlderHome("inf:automation:save", STARTS_TASK, [])).toThrow(
      "Update Infinitary on the computer where your first mate lives before having an automation start a task.",
    );
    expect(() => refuseForOlderHome("inf:automation:save", WAKES_FIRST_MATE, [])).not.toThrow();
  });
});

describe("a view whose home has the change", () => {
  it("sends each request on", () => {
    const changes = ["project-icons", "project-groups", "automation-starts-a-task"];
    expect(() => refuseForOlderHome("inf:projects:set-icon", SET_ICON, changes)).not.toThrow();
    expect(() =>
      refuseForOlderHome("inf:projects:groups:preview", GROUP_PREVIEW, changes),
    ).not.toThrow();
    expect(() => refuseForOlderHome("inf:automation:save", STARTS_TASK, changes)).not.toThrow();
  });
});
