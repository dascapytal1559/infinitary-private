import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, test } from "@playwright/test";
import { readPicture } from "../../src/core/pictureFormat";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { seedProject } from "../../src/core/workspace/seedProject";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { regionShot, windowShot } from "./pictures";
import { openListEntry, settingRow } from "./settings";
import { pressWindowKey, runFromSearch } from "./windowKeys";

// Settings → Features reads a PNG per feature row id (FORK.md). Selected
// journeys need no export folder: each run keeps its own pictures unless
// FORK_PICTURES_DIR names one. Against upstream, FORK_PICTURES_BEFORE=1
// keeps the views available there as the features' "-before" pictures.
const before = process.env.FORK_PICTURES_BEFORE === "1";

function fixture(): string {
  const dir = scratchDir("infinitary-fork-pictures-");
  const db = openDatabase(dir);
  seedProject(db, { id: "repo-web", name: "website", path: join(dir, "website"), addedAt: 1 });
  seedProject(db, { id: "repo-shop", name: "shop", path: join(dir, "shop"), addedAt: 2 });
  const tasks = new TaskService({ db, strict: true });
  for (const [id, title, repoId, status] of [
    ["web-1", "Redo the landing page", "repo-web", "running"],
    ["web-2", "Fix the footer links", "repo-web", "idle"],
    ["shop-1", "Wire up the checkout", "repo-shop", "running"],
    ["shop-2", "Count the stock nightly", "repo-shop", "idle"],
  ] as const) {
    const worktreeDir = join(dir, "crew", id);
    mkdirSync(worktreeDir, { recursive: true });
    seedTask(tasks, { id, title, status, repoId, worktreeDir });
  }
  db.close();
  return dir;
}

test("photographs the views the fork's features live in", async () => {
  test.setTimeout(300_000);
  const out = process.env.FORK_PICTURES_DIR || test.info().outputPath("fork-pictures");
  mkdirSync(out, { recursive: true });
  const app = await launchApp({ userDataDir: fixture(), withMockProvider: true });
  const { page } = app;
  const failed: string[] = [];
  /** One picture of a feature; upstream's build lacks some views, which a before run leaves out. */
  const snap = async (id: string, region: (() => Locator) | "window") => {
    const file = join(out, `${id}${before ? "-before" : ""}.png`);
    try {
      if (region === "window") await windowShot(page, file);
      else await regionShot(region(), file);
    } catch (error) {
      if (!before) throw error;
      failed.push(`${id}: ${String(error).split("\n")[0]}`);
      return;
    }
    expect(readPicture(readFileSync(file))?.format.extension, id).toBe("png");
  };
  const tab = (name: string) => page.getByRole("tab", { name });
  /** Upstream's build lacks some tabs, so a before run leaves out a view it cannot reach. */
  const reach = async (view: () => Promise<void>) => {
    try {
      await view();
    } catch (error) {
      if (!before) throw error;
      failed.push(String(error).split("\n")[0] ?? "");
    }
  };
  try {
    await resizeWindow(app.app, page, { width: 1180, height: 860 });

    await test.step("home page", async () => {
      await runFromSearch(app.app, page, "crew-grouping.project");
      await expect(page.locator('[data-computer-cluster^="project:"]')).toHaveCount(2);
      for (const id of [
        "project-suns",
        "project-labels",
        "project-groups-hold-their-wings",
        "tilted-project-rings",
        "crew-label-readability",
      ])
        await snap(id, "window");
    });

    await test.step("settings", async () => {
      await resizeWindow(app.app, page, { width: 1180, height: 1300 });
      await pressWindowKey(app.app, ",", ["meta"]);
      const column = () => page.locator("[data-settings-column]");
      await snap(
        "runbooks-automation-programs-knowledge-and-features-side-by-side-in-settings",
        () => page.locator("[data-settings-nav]"),
      );
      await snap("a-fork-badge-on-the-forks-own-settings", () =>
        page.locator("[data-settings-nav]"),
      );
      await tab(m.panelSettingsAppearance()).click();
      await snap("a-theme-that-follows-the-computer", () => settingRow(page, "theme-follow"));
      await snap("panel-spacing", () => settingRow(page, "panel-spacing"));
      await snap("select-chevrons", () => settingRow(page, "crew-grouping"));
      await reach(async () => {
        await tab(m.panelSettingsKnowledge()).click({ timeout: 5000 });
        await snap("knowledge-in-settings", column);
      });
      await reach(async () => {
        await tab(m.panelSettingsFork()).click({ timeout: 5000 });
        await openListEntry(page, "fork", "project-suns");
        await snap("the-forks-features-in-settings", () => page.locator("[data-list-page=fork]"));
        await snap("list-and-detail-pages-in-settings", () =>
          page.locator("[data-list-page=fork]"),
        );
      });
    });
  } finally {
    await app.close();
  }
  if (failed.length) console.log(`Left out of the before pictures:\n${failed.join("\n")}`);
});
