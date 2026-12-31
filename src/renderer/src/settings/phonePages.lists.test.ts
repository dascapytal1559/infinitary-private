import { automationRuleSchema } from "@shared/automation";
import { forkFeatureList } from "@shared/forkFeatures";
import { runbookViewSchema } from "@shared/runbooks";
import { describe, expect, it } from "vitest";
import { featurePage, featuresPage } from "./phoneForkPages";
import { automationPage, runbooksPage } from "./phonePages";

/**
 * INF-489's approved plan, part iphone-list-pages: the phone's Runbooks,
 * Automation and Features read as the desktop's list pages do, Find with the
 * count first, then groups with their counts. The captain set the lines per
 * row: "automation should be two lines", "same as programs, we dont need
 * right-aligned label", "runbooks and features 1 line". The task's goal: an
 * automation's second line is worded as on the desktop.
 */

const NOW = Date.UTC(2026, 11, 21, 22, 0);

/**
 * Fixture: four rules as the home lists them, parsed by the published
 * schema: a running daily one, a paused daily one, a weekly draft, and an
 * event rule whose every look has failed for an hour with the integration's
 * own answer.
 */
describe("the phone's Automation list", () => {
  const rule = (id: string, name: string, state: string, extra: Record<string, unknown> = {}) =>
    automationRuleSchema.parse({
      id,
      name,
      state,
      spec: { kind: "daily", hour: 8, minute: 0, timeZone: "Australia/Melbourne" },
      prompt: "Sum up what changed overnight and what waits for me.",
      revision: 1,
      nextFire: null,
      lastFired: null,
      captainRequested: true,
      ...extra,
    });
  const rules = [
    rule("morning", "Morning summary", "enabled", { nextFire: NOW + 3_600_000 }),
    rule("goodnight", "Goodnight sync", "paused"),
    rule("wrap-up", "Friday wrap-up", "draft", {
      spec: { kind: "weekly", days: [5], hour: 17, minute: 0, timeZone: "Australia/Melbourne" },
    }),
    rule("photos", "Photo import watch", "enabled", {
      spec: { kind: "event", integration: "Photos", event: "photo_added" },
      when: "When a photo arrives in Photos",
      failing: { since: NOW - 3_600_000, reason: "The camera folder was not there" },
    }),
  ];
  const page = (find = "") =>
    automationPage({ list: { state: "ready", rules }, home: "Studio Mac", find });

  it("lists the failing rule to look at first, then the rest, each group with its count", () => {
    expect(
      page().listed.map((group) => [group.label, group.count, group.rows.map((row) => row.id)]),
    ).toEqual([
      ["To look at", "1", ["photos"]],
      ["Schedules and events", "3", ["morning", "goodnight", "wrap-up"]],
    ]);
    expect(page().find).toBe("Find in 4 automations");
  });

  it("gives every row the desktop's second line: the reason, else the schedule led by its state", () => {
    const lines = Object.fromEntries(
      page().listed.flatMap((group) => group.rows.map((row) => [row.id, [row.mark, ...row.lines]])),
    );
    expect(lines).toEqual({
      photos: ["warn", "The camera folder was not there"],
      morning: ["ok", "Running\u2003Every day at 8:00 AM"],
      goodnight: ["idle", "Paused\u2003Every day at 8:00 AM"],
      "wrap-up": ["ring", "Draft\u2003Fridays at 5:00 PM"],
    });
  });

  it("keeps the rows Find holds, and says so when it holds none", () => {
    expect(page("friday").listed.flatMap((group) => group.rows.map((row) => row.id))).toEqual([
      "wrap-up",
    ]);
    expect(page("friday").noMatch).toBeUndefined();
    expect(page("harvest").listed).toEqual([]);
    expect(page("harvest").noMatch).toBe("Nothing matches.");
  });

  it("keeps each rule's own action on the rows Android draws", () => {
    expect(page().rules.map((row) => row.action?.id)).toEqual([
      "pause",
      "resume",
      "review",
      "pause",
    ]);
  });
});

/**
 * Fixture: three built-in runbooks, one of them off and one an organization
 * blocks, and a project's own, parsed by the published schema.
 */
describe("the phone's Runbooks list", () => {
  const books = [
    {
      id: "rigor-levels",
      name: "Rigor levels",
      description: "What each rigor level asks of a change.",
      enabled: true,
    },
    {
      id: "advanced-architecture",
      name: "Advanced architecture",
      description: "Map a project as flat diagrams.",
      enabled: false,
    },
    {
      id: "lessons",
      name: "Lessons",
      description: "Teach a subject across days.",
      enabled: false,
      policyBlocked: true,
    },
  ]
    .map((book) => runbookViewSchema.parse({ ...book, source: "builtin" }))
    .concat(
      runbookViewSchema.parse({
        id: "release@website",
        name: "Release",
        description: "How a release goes out.",
        enabled: true,
        project: {
          id: "website",
          name: "Website",
          repository: { id: "website", name: "website" },
          folder: "release",
        },
      }),
    );
  const page = (find = "") => runbooksPage({ books, home: "Studio Mac", find });

  it("puts Yours first, saying where yours appear, then Built in with its count", () => {
    expect(page().listed.map((group) => [group.label, group.count, group.empty])).toEqual([
      ["Yours", "0", "Runbooks you add or make with the first mate appear here."],
      ["Built in", "3", undefined],
      ["From your projects: Website", "1", undefined],
    ]);
    expect(page().find).toBe("Find in 4 runbooks");
  });

  it("ends an off runbook's one line with Off, and marks the one its organization blocks to look at", () => {
    const rows = page().listed[1]?.rows ?? [];
    expect(rows.map((row) => [row.name, row.mark, row.end ?? null, row.state])).toEqual([
      ["Rigor levels", "ok", null, "On"],
      ["Advanced architecture", "ring", "Off", "Off"],
      ["Lessons", "warn", null, "Off"],
    ]);
  });

  it("finds by a runbook's words or its project's name, and leaves out the groups Find empties", () => {
    expect(
      page("flat diagrams").listed.map((group) => [group.label, group.rows.map((row) => row.id)]),
    ).toEqual([["Built in", ["advanced-architecture"]]]);
    expect(page("website").listed.flatMap((group) => group.rows.map((row) => row.id))).toEqual([
      "release@website",
    ]);
    expect(page("harvest").noMatch).toBe("No runbooks match.");
  });
});

/** Fixture: FORK.md as this build holds it, through the computer's own answer to a phone. */
describe("the phone's Features list and a feature's page", () => {
  it("finds a feature by why the fork has it, under its area with the count", () => {
    const page = featuresPage({ areas: forkFeatureList(), find: "padding cannot move" });
    expect(page.listed).toEqual([
      {
        id: "Settings",
        label: "Settings",
        count: "1",
        quiet: false,
        rows: [{ id: "select-chevrons", name: "Select chevrons" }],
      },
    ]);
  });

  it("opens the feature with its area, its words and its why, named by its id", () => {
    const { feature } = featurePage({ areas: forkFeatureList(), id: "select-chevrons" });
    expect(feature).toMatchObject({
      item: "select-chevrons",
      title: "Select chevrons",
      state: "Settings",
      why: {
        title: "Why",
        words: "The system arrow sits about 4 px inside the border, and padding cannot move it.",
      },
    });
  });

  it("opens a feature from a computer that sends no id by its name, and names no item", () => {
    const areas = forkFeatureList().map((area) => ({
      ...area,
      features: area.features.map(({ name, summary }) => ({ name, summary })),
    }));
    const { feature } = featurePage({ areas, id: "Select chevrons" });
    expect(feature?.title).toBe("Select chevrons");
    expect(feature?.item).toBeUndefined();
    expect(feature?.why).toBeUndefined();
  });

  // INF-589's design pass, row 39, which the captain chose: "The phone shows and
  // sets the computer's stars. A star set anywhere shows everywhere."
  it("marks what the computer stars, and offers a star only where the computer sends stars", () => {
    const areas = forkFeatureList(undefined, ["Select chevrons"]);
    expect(featuresPage({ areas, find: "padding cannot move" }).listed[0]?.rows).toEqual([
      { id: "select-chevrons", name: "Select chevrons", starred: true },
    ]);
    expect(featurePage({ areas, id: "select-chevrons" }).feature?.starred).toBe(true);
    expect(featurePage({ areas, id: "project-suns" }).feature?.starred).toBe(false);
    const older = featurePage({ areas: forkFeatureList(), id: "select-chevrons" }).feature;
    expect(older).not.toHaveProperty("starred");
  });
});
