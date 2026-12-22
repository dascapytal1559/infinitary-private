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
 * a program opens beside the list and only says how to stop it; a failed read
 * keeps the last list with its age; and no list installed means no section.
 * What every list page does is tests/browser/settings-list-page.test.tsx's.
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

test("Settings → Programs lists every program, opens one beside the list, and keeps its last list when a read fails", async () => {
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
  const rows = section.locator("[data-list-group] [data-list-row]");
  const row = (name: string) =>
    section.locator("[data-list-group]").getByRole("button", { name, exact: true });
  const find = section.locator("[data-list-find]");
  const refresh = section.getByRole("button", { name: m.settingsProgramsRefresh(), exact: true });
  const entry = section.locator("[data-list-entry]");
  const total = entry.getByRole("heading", { level: 2 });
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
      await expect(total).toHaveText(m.settingsProgramsCount({ count: 16 }));
      const groups = section.locator("[data-list-group]");
      expect(
        await groups.evaluateAll((all) =>
          all.map((group) =>
            [...(group.firstElementChild?.children ?? [])].map((part) => part.textContent),
          ),
        ),
      ).toEqual([
        [m.settingsProgramsToLookAt(), "3"],
        ["Studio", "7"],
        ["NAS", "3"],
        ["Media box", "2"],
        ["Public server", "2"],
      ]);
      // The computer that did not answer stands with the 16 programs.
      await expect(rows).toHaveCount(17);
      await expect(row("Media box")).toHaveAccessibleDescription(
        m.settingsProgramsComputerUnread({ why: errorOf("media-box") }),
      );
      await expect(row("Screen recordings to the NAS")).toContainText(
        new RegExp(problemOf("Screen recordings to the NAS"), "i"),
      );
    });

    await test.step("Find and Refresh come before the list, and a program opens as the arrows reach it", async () => {
      await focusOn(find);
      await find.fill("programs CHECK");
      await expect(rows).toHaveCount(1);
      await find.fill("");
      await pressKey(find, "Tab");
      await expect(refresh).toBeFocused();
      await pressKey(refresh, "Tab");
      await expect(rows.first()).toBeFocused();
      await pressKey(rows.first(), "End");
      await expect(rows.last()).toBeFocused();
      await expect(total).toHaveText(await rows.last().locator("[data-list-name]").innerText());
      await pressKey(rows.last(), "Home");
      await pressKey(rows.first(), "ArrowDown");
      await expect(total).toHaveText(await rows.nth(1).locator("[data-list-name]").innerText());
    });

    await test.step("an open program says how to stop it and offers no stop", async () => {
      await focusOn(row("Programs check"));
      await pressKey(row("Programs check"), "Enter");
      await expect(row("Programs check")).toHaveAttribute("aria-current", "true");
      await expect(total).toHaveText("Programs check");
      await expect(entry).toContainText("/Users/sam/.local/share/programs/programs-check");
      await expect(entry).toContainText("~/.local/state/programs/check.log");
      await expect(entry).toContainText("launchctl bootout");
      await expect(entry.getByRole("button")).toHaveText([
        m.settingsListAskAboutThis(),
        m.settingsProgramsShowKept(),
      ]);
    });

    await test.step("its Kept running job opens on its row in Automation", async () => {
      const link = section.locator("[data-program-kept]");
      await focusOn(link);
      await pressKey(link, "Enter");
      const job = settingsSection(page, "automation").locator('[data-kept-job="3f9c1d20-s1"]');
      await expect(job).toContainText(KEPT);
      await expect(job.locator("[data-kept-check]")).toBeFocused();
    });

    await test.step("a read that fails keeps the last list, says how old it is, and gives the keyboard back", async () => {
      const programs = page.locator(`[data-settings-tab="${SECTION}"]`);
      await focusOn(programs);
      await pressKey(programs, "Enter");
      // It comes back to the program it was left on, and Esc to the page's own facts.
      await expect(total).toHaveText("Programs check");
      await focusOn(row("Programs check"));
      await pressKey(row("Programs check"), "Escape");
      await expect(total).toHaveText(m.settingsProgramsCount({ count: 16 }));
      await expect(refresh).toHaveAttribute("aria-busy", "false");
      await expect(section.locator("[data-programs-failed]")).toHaveCount(0);
      failProgramsList(homeDir);
      await focusOn(refresh);
      await pressKey(refresh, "Enter");
      await expect(section.locator("[data-programs-failed]")).toBeVisible();
      await expect(section.locator("[data-programs-read]")).toContainText(
        m.settingsProgramsLastRead({ age: m.recordAgeHours({ count: 3 }) }),
      );
      await expect(rows).toHaveCount(17);
      await expect(refresh).toBeFocused();

      installProgramsList(homeDir, { count: 15 });
      await pressKey(refresh, "Enter");
      await expect(total).toHaveText(m.settingsProgramsCount({ count: 15 }));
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
