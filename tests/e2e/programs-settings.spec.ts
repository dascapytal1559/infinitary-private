import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { KeptJobs } from "../../src/core/tasks/keptJobs";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { failProgramsList, installProgramsList, READING } from "./programsFixture";
import { settingsSection } from "./settings";
import { focusOn, pressKey, pressWindowKey } from "./windowKeys";

/**
 * Settings → Programs (docs/programs-list.md), the captain's approved plan for
 * "one place to track all of our engineering related jobs and programs": the
 * installed list's total, what there is to look at first, then each computer;
 * a row opens in place and only says how to stop its program; a failed read
 * keeps the last list with its age; and no list installed means no section.
 * Every feature works from the keyboard (AGENTS.md).
 *
 * The list is a stand-in program that prints a reading the installed one made
 * (src/core/programs/programsList.integration.test.ts), read three hours ago.
 */
const SECTION = "jobs-and-programs";
const KEPT = "Daily check of the programs list";

/** A row's words for what is wrong, and a computer's for why it did not answer. */
const problemOf = (name: string) =>
  READING.programs.find((program) => program.name === name)?.problems[0] ?? "";
const errorOf = (id: string) => READING.computers.find((one) => one.id === id)?.error ?? "";

/** Settings by its key, and the names of its tabs in order. */
async function openSettings(page: Page, app: Parameters<typeof pressWindowKey>[0]) {
  await pressWindowKey(app, ",", ["meta"]);
  await expect(page.locator('[data-settings-tab="knowledge"]')).toBeVisible();
  return page
    .locator("[data-settings-tab]")
    .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("data-settings-tab")));
}

test("Settings → Programs lists every program, opens one in place, and keeps its last list when a read fails", async () => {
  const userDataDir = scratchDir("infinitary-programs-");
  const keptFolder = join(userDataDir, "kept", "3f9c1d20-s1");
  mkdirSync(keptFolder, { recursive: true });
  new KeptJobs(join(userDataDir, "kept", "jobs.json")).record(
    [
      {
        id: "s1",
        label: KEPT,
        check: "true",
        remove: "true",
        folder: keptFolder,
        account: "captain",
      },
    ],
    { computer: null, task: "3f9c1d20", key: "INF-7" },
  );
  const { app, page, homeDir, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    prepareHome: installProgramsList,
  });
  const section = settingsSection(page, SECTION);
  const rows = section.locator("button[data-program-face]");
  const row = (name: string) => section.getByRole("button", { name, exact: true });
  const filter = section.locator("[data-programs-filter]");
  const refresh = section.locator("[data-programs-refresh]");
  try {
    await test.step("the section stands between Automation and Knowledge, reached by the arrows", async () => {
      await openSettings(page, app);
      const automation = page.locator('[data-settings-tab="automation"]');
      await focusOn(automation);
      await pressKey(automation, "Enter");
      await pressKey(automation, "ArrowDown");
      await expect(page.locator(`[data-settings-tab="${SECTION}"]`)).toBeFocused();
      await expect(section).toBeVisible();
    });

    await test.step("it says the list's own total, what there is to look at first, then each computer", async () => {
      await expect(section.locator("[data-programs-count]")).toHaveText(
        `16 · ${m.settingsProgramsToLookAtCount({ count: 3 })}`,
      );
      await expect(section.getByRole("list")).toHaveCount(5);
      expect(
        await section
          .getByRole("list")
          .evaluateAll((lists) => lists.map((list) => list.getAttribute("aria-label"))),
      ).toEqual([
        m.settingsProgramsToLookAt(),
        "Studio · 7",
        "NAS · 3",
        "Media box · 2",
        "Public server · 2",
      ]);
      await expect(section.locator('[data-computer="media-box"]')).toContainText(
        errorOf("media-box"),
      );
      await expect(rows).toHaveCount(16);
      await expect(rows.first()).toContainText(problemOf("Screen recordings to the NAS"));
    });

    await test.step("the list is one Tab stop after Refresh, and arrows, Home and End move through it", async () => {
      await focusOn(filter);
      await pressKey(filter, "Tab");
      await expect(refresh).toBeFocused();
      await pressKey(refresh, "Tab");
      await expect(rows.first()).toBeFocused();
      await pressKey(rows.first(), "ArrowDown");
      await expect(row("Jellyfin")).toBeFocused();
      await pressKey(row("Jellyfin"), "End");
      await expect(rows.last()).toBeFocused();
      await pressKey(rows.last(), "Home");
      await expect(rows.first()).toBeFocused();
    });

    await test.step("Enter opens a row in place, which says how to stop the program and offers no stop", async () => {
      await focusOn(filter);
      await filter.fill("programs CHECK");
      await expect(rows).toHaveCount(1);
      await pressKey(filter, "Tab");
      await pressKey(refresh, "Tab");
      const check = row("Programs check");
      await expect(check).toBeFocused();
      await expect(check).toHaveAttribute("aria-expanded", "false");
      await pressKey(check, "Enter");
      await expect(check).toHaveAttribute("aria-expanded", "true");
      const details = section.locator("[data-program-details]");
      await expect(details).toContainText("/Users/sam/.local/share/programs/programs-check");
      await expect(details).toContainText("~/.local/state/programs/check.log");
      await expect(details).toContainText("launchctl bootout");
      await expect(details.getByRole("button")).toHaveText([m.settingsProgramsShowKept()]);
    });

    await test.step("its Kept running job opens on its row in Automation", async () => {
      await pressKey(row("Programs check"), "Tab");
      const link = section.locator("[data-program-kept]");
      await expect(link).toBeFocused();
      await pressKey(link, "Enter");
      const job = settingsSection(page, "automation").locator('[data-kept-job="3f9c1d20-s1"]');
      await expect(job).toContainText(KEPT);
      await expect(job.locator("[data-kept-check]")).toBeFocused();
    });

    await test.step("a read that fails keeps the last list, says how old it is, and gives the keyboard back", async () => {
      const programs = page.locator(`[data-settings-tab="${SECTION}"]`);
      await focusOn(programs);
      await pressKey(programs, "Enter");
      await expect(refresh).toBeEnabled();
      await expect(section.locator("[data-programs-failed]")).toHaveCount(0);
      failProgramsList(homeDir);
      await focusOn(refresh);
      await pressKey(refresh, "Enter");
      await expect(section.locator("[data-programs-failed]")).toBeVisible();
      await expect(section.locator("[data-programs-read]")).toContainText(
        m.settingsProgramsLastRead({ age: m.recordAgeHours({ count: 3 }) }),
      );
      await expect(rows).toHaveCount(16);
      await expect(refresh).toBeFocused();

      installProgramsList(homeDir, { to_look_at: 2 });
      await pressKey(refresh, "Enter");
      await expect(section.locator("[data-programs-count]")).toHaveText(
        `16 · ${m.settingsProgramsToLookAtCount({ count: 2 })}`,
      );
      await expect(section.locator("[data-programs-failed]")).toHaveCount(0);
    });
  } finally {
    await close();
  }
});

test("Settings has no Programs section where no list is installed", async () => {
  const { app, page, close } = await launchApp({ withMockProvider: true });
  try {
    const tabs = await openSettings(page, app);
    expect(tabs.slice(tabs.indexOf("automation"), tabs.indexOf("automation") + 2)).toEqual([
      "automation",
      "knowledge",
    ]);
  } finally {
    await close();
  }
});
