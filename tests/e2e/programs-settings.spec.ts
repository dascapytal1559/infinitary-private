import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { KeptJobs } from "../../src/core/tasks/keptJobs";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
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
const READING = join(import.meta.dirname, "../fixtures/programs-reading.json");
const KEPT = "Daily check of the programs list";

const listFolder = (homeDir: string) => join(homeDir, ".local/share/programs");

function installList(homeDir: string): void {
  const folder = listFolder(homeDir);
  mkdirSync(folder, { recursive: true });
  const reading = JSON.parse(readFileSync(READING, "utf8"));
  // e2e-fixture: input -- Author the list the person installed, and its reading.
  writeFileSync(
    join(folder, "reading.json"),
    JSON.stringify({ ...reading, read_at: Date.now() / 1000 - 3 * 3600 - 60 }),
  );
  // e2e-fixture: input -- As above; with no reading beside it, it fails as a list does.
  writeFileSync(join(folder, "programs"), '#!/bin/sh\nexec cat "$(dirname "$0")/reading.json"\n');
  chmodSync(join(folder, "programs"), 0o755);
}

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
  let home = "";
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    prepareHome: (homeDir) => {
      home = homeDir;
      installList(homeDir);
    },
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
      await expect(section.locator("[data-programs-count]")).toHaveText("16 · 3 to look at");
      await expect(section.getByRole("list")).toHaveCount(5);
      expect(
        await section
          .getByRole("list")
          .evaluateAll((lists) => lists.map((list) => list.getAttribute("aria-label"))),
      ).toEqual(["To look at", "Studio · 7", "NAS · 3", "Media box · 2", "Public server · 2"]);
      await expect(section.locator('[data-computer="media-box"]')).toContainText(
        "Operation timed out",
      );
      await expect(rows).toHaveCount(16);
      await expect(rows.first()).toContainText("overdue: its last run was 11 days ago");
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
      const reading = join(listFolder(home), "reading.json");
      const good = readFileSync(reading, "utf8");
      const programs = page.locator(`[data-settings-tab="${SECTION}"]`);
      await focusOn(programs);
      await pressKey(programs, "Enter");
      await expect(refresh).toBeEnabled();
      await expect(section.locator("[data-programs-failed]")).toHaveCount(0);
      // e2e-fixture: input -- The list stops with an error from here on.
      writeFileSync(join(listFolder(home), "programs"), "#!/bin/sh\nexit 1\n");
      await focusOn(refresh);
      await pressKey(refresh, "Enter");
      await expect(section.locator("[data-programs-failed]")).toContainText(
        "Couldn't read the list at",
      );
      await expect(section.locator("[data-programs-read]")).toContainText("Last read 3 hr ago.");
      await expect(rows).toHaveCount(16);
      await expect(refresh).toBeFocused();

      // e2e-fixture: input -- It answers again, with one program fewer to look at.
      writeFileSync(reading, good.replace('"to_look_at":3', '"to_look_at":2'));
      writeFileSync(
        join(listFolder(home), "programs"),
        '#!/bin/sh\nexec cat "$(dirname "$0")/reading.json"\n',
      );
      await pressKey(refresh, "Enter");
      await expect(section.locator("[data-programs-count]")).toHaveText("16 · 2 to look at");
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
