import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { claudeClientFloor } from "../../src/core/claude/claudeCli";
import { claimLink } from "../../src/core/devices/dial";
import * as m from "../../src/shared/i18n/messages.generated";
import {
  PROGRAM_UPDATES_CHANGE,
  type ProgramFact,
  programUpdatesViewSchema,
} from "../../src/shared/programUpdates";
import { CLAUDE_PROVIDER_ID } from "../../src/shared/providers";
import { connectClient } from "../helpers/connectionClient";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { claudeOwnFolderHome, writeMockClaudeClient } from "./mockClaudeClient";
import { regionShot } from "./pictures";
import { codexAt, updatingAgyHome } from "./programUpdateFixtures";
import { settingRow } from "./settings";
import { runFromSearch } from "./windowKeys";

/**
 * The captain's ask (INF-623): "if any of the provider models or harnesses
 * updated, um we get an update update notice and we can click update
 * directly in in T3 code to update the underlying harnesses ... I want it
 * in infinitary." Each computer reads its programs' newest releases from a
 * stand-in release site, the first mate's own runs stand-in updaters, a
 * computer that runs work answers the orders, one too old for them is told
 * to update Infinitary first, and another computer's window that controls
 * this one reads the same list and asks the same Update.
 */

const FLOOR = claudeClientFloor();
if (!FLOOR) throw new Error("The Claude Agent SDK names no Claude Code floor.");
/** A Claude Code release one patch past the oldest the app drives. */
const CLAUDE_NEWEST = FLOOR.replace(/\d+$/, (patch) => String(Number(patch) + 1));
/** Antigravity CLI's and Codex CLI's releases as their sites answered on 2026-12-22. */
const AGY_INSTALLED = "1.6.1";
const AGY_NEWEST = "1.6.2";
const CODEX_NEWEST = "0.179.0";
/** The account each other computer says it runs as, another user than the test's own. */
const BUILDER = { name: "builder", uid: (process.getuid?.() ?? 0) + 1 };

/** One origin answering the three release sources' paths (`newestReleaseUrl`). */
async function releaseSite(): Promise<{ server: Server; origin: string }> {
  const server = createServer((request, response) => {
    const path = request.url ?? "";
    if (path.startsWith("/claude-code-releases/")) return void response.end(`${CLAUDE_NEWEST}\n`);
    if (path.startsWith("/manifests/"))
      return void response.end(JSON.stringify({ version: AGY_NEWEST }));
    if (path === "/@openai%2fcodex/latest")
      return void response.end(JSON.stringify({ name: "@openai/codex", version: CODEX_NEWEST }));
    response.statusCode = 404;
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

test("the crew's programs update from the notice and from a refusal, on every computer", async () => {
  const userDataDir = scratchDir("infinitary-e2e-");
  const accountId = "acct_claude_updates";
  seedAccountStore(userDataDir, CLAUDE_PROVIDER_ID, accountId, { recursive: true, mode: 0o700 });
  seedAccountRegistry(
    userDataDir,
    [
      {
        id: accountId,
        providerId: CLAUDE_PROVIDER_ID,
        kind: "subscription_oauth",
        label: "Personal",
        enabled: true,
        createdAt: Date.parse("2026-08-01T00:00:00Z"),
      },
    ],
    {},
    { mode: 0o600 },
  );
  const site = await releaseSite();
  const agy = { versionFile: "" };
  const app = await launchApp({
    withMockProvider: true,
    userDataDir,
    prepareHome: updatingAgyHome(
      agy,
      { installed: AGY_INSTALLED, newest: AGY_NEWEST },
      claudeOwnFolderHome(userDataDir),
    ),
    env: {
      INFINITARY_PROGRAM_RELEASES_URL: site.origin,
      INFINITARY_JOINS_FROM_ANOTHER_MAC: "1",
      INFINITARY_CLAUDE_CLI: writeMockClaudeClient(join(userDataDir, "claude-client"), {
        version: "1.0.0",
        updatesTo: CLAUDE_NEWEST,
      }),
      INFINITARY_CODEX_CLI: codexAt(join(userDataDir, "codex-cli"), CODEX_NEWEST),
    },
  });
  const peers: Awaited<ReturnType<typeof connectClient>>[] = [];
  try {
    const { page } = app;
    await resizeWindow(app.app, page, { width: 1280, height: 900 });

    // A computer on this version answers for its own Claude Code, one patch behind.
    const buildPath = "/Users/builder/.local/bin/claude";
    const builds: ProgramFact = {
      program: "claude-code",
      path: buildPath,
      version: FLOOR,
      minimum: FLOOR,
      newest: CLAUDE_NEWEST,
    };
    const asked: unknown[] = [];
    const invite = () =>
      page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" })).then((i) => i.link);
    const buildMac = await claimLink(await invite(), {
      kind: "mac",
      name: "Build Mac",
      user: BUILDER,
    });
    peers.push(
      await connectClient(buildMac, {
        as: "work",
        changes: [PROGRAM_UPDATES_CHANGE],
        answer: (channel, args) => {
          if (channel === "inf:program-update:facts") return { programs: [builds] };
          if (channel === "inf:program-update:run") {
            asked.push(args);
            builds.version = CLAUDE_NEWEST;
            return { ok: true, version: CLAUDE_NEWEST };
          }
          throw new Error(`Build Mac answers no ${channel}.`);
        },
      }),
    );
    // A computer from before the change cannot be asked, and says so.
    const oldMac = await claimLink(await invite(), { kind: "mac", name: "Old Mac", user: BUILDER });
    peers.push(await connectClient(oldMac, { as: "work", changes: [] }));

    // The notice counts every newer release: Claude Code and agy here, Claude Code on Build Mac.
    const notice = page.locator("[data-program-updates-notice] button").first();
    await expect(notice).toHaveAccessibleName(m.updateProgramsAvailable({ count: 3 }));
    const bar = page.locator("[data-topbar-actions]");
    await regionShot(bar, test.info().outputPath("evidence", "topbar-actions.png"));

    // The refusal on the Claude account row turns into Update.
    await runFromSearch(app.app, page, "settings.open");
    await page.getByRole("tab", { name: "Intelligence" }).click();
    const row = page.locator(`[data-account-row="${accountId}"]`);
    await expect(row.getByText(/Claude Code 1\.0\.0 is installed/)).toBeVisible();
    const update = row.locator('[data-program-update="claude-code"]');
    await expect(update).toHaveText(m.updateProgramsUpdate());
    await regionShot(row, test.info().outputPath("evidence", "account-row-refusal.png"));
    await update.click();
    // Once the updater finished, the row reads the client again and says nothing is wrong.
    await expect(row.getByText(/Claude Code 1\.0\.0 is installed/)).toHaveCount(0);
    await expect(update).toHaveCount(0);
    await regionShot(row, test.info().outputPath("evidence", "account-row-updated.png"));

    // Settings' own row lists what is left.
    await page.getByRole("tab", { name: "General", exact: true }).click();
    const settings = settingRow(page, "program-updates");
    await expect(settings).toContainText(m.updateProgramsCount({ count: 2 }));
    await regionShot(settings, test.info().outputPath("evidence", "settings-programs.png"));
    await page.keyboard.press("Escape");

    // The notice, opened from the keyboard, offers the rest with Update in focus.
    await runFromSearch(app.app, page, "updates.programs");
    const panel = page.locator("[data-program-updates-panel]");
    await expect(panel.locator("#program-updates-title")).toHaveText(
      m.updateProgramsTitle({ count: 2 }),
    );
    const home = panel.locator('[data-program-computer="home"]');
    const build = panel.locator(`[data-program-computer="${buildMac.deviceId}"]`);
    const old = panel.locator(`[data-program-computer="${oldMac.deviceId}"]`);
    await expect(home.locator('[data-program="antigravity-cli"]')).toContainText(
      m.updateProgramsNewer({
        name: "Antigravity CLI",
        version: AGY_INSTALLED,
        newest: AGY_NEWEST,
      }),
    );
    await expect(build.locator('[data-program="claude-code"]')).toContainText(
      m.updateProgramsNewer({ name: "Claude Code", version: FLOOR, newest: CLAUDE_NEWEST }),
    );
    await expect(old).toContainText(m.updateProgramsNeedsInfinitary());
    await expect(home.locator('[data-program="codex-cli"]')).toHaveCount(0);
    await expect(home.locator('[data-program="claude-code"] [data-program-step]')).toHaveText(
      m.updateProgramsUpdated({ version: CLAUDE_NEWEST }),
    );
    const go = panel.getByRole("button", { name: m.updateProgramsUpdate(), exact: true });
    await expect(go).toBeFocused();
    await regionShot(panel, test.info().outputPath("evidence", "notice-open.png"));

    // Another computer's window that controls this one reads the same list and asks the same Update.
    const air = await claimLink(await invite(), {
      kind: "mac",
      name: "MacBook Air",
      window: true,
      user: BUILDER,
    });
    const controlling = await connectClient(air, {
      as: "view",
      changes: [PROGRAM_UPDATES_CHANGE],
    });
    peers.push(controlling);
    const seen = programUpdatesViewSchema.parse(
      await controlling.invoke("inf:program-updates:status", []),
    );
    expect(seen.computers.map((computer) => computer.deviceId)).toEqual([
      null,
      buildMac.deviceId,
      oldMac.deviceId,
    ]);
    await controlling.invoke("inf:program-updates:update", [
      { computers: [{ deviceId: buildMac.deviceId }] },
    ]);
    await expect
      .poll(async () => {
        const now = programUpdatesViewSchema.parse(
          await controlling.invoke("inf:program-updates:status", []),
        );
        return now.computers.find((computer) => computer.deviceId === buildMac.deviceId)
          ?.programs[0]?.step;
      })
      .toBe("updated");

    await page.keyboard.press("Enter");

    await expect(home.locator('[data-program="antigravity-cli"]')).toHaveAttribute(
      "data-step",
      "updated",
    );
    await expect(build.locator('[data-program="claude-code"]')).toHaveAttribute(
      "data-step",
      "updated",
    );
    await expect(build.locator('[data-program="claude-code"] [data-program-step]')).toHaveText(
      m.updateProgramsUpdated({ version: CLAUDE_NEWEST }),
    );
    await expect(panel).toContainText(m.updateProgramsRowCurrent());
    expect(readFileSync(agy.versionFile, "utf8").trim()).toBe(AGY_NEWEST);
    expect(asked).toEqual([[{ program: "claude-code", path: buildPath }]]);
    await regionShot(panel, test.info().outputPath("evidence", "notice-updated.png"));
  } finally {
    for (const peer of peers) await peer.close();
    await app.close();
    site.server.close();
  }
});
