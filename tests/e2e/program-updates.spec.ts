import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { claudeClientFloor } from "../../src/core/claude/claudeCli";
import { claimLink } from "../../src/core/devices/dial";
import { joinHome } from "../../src/core/helper/join";
import * as m from "../../src/shared/i18n/messages.generated";
import { PROGRAM_UPDATES_CHANGE, programUpdatesViewSchema } from "../../src/shared/programUpdates";
import { CLAUDE_PROVIDER_ID } from "../../src/shared/providers";
import { connectClient } from "../helpers/connectionClient";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { type HelperRun, startHelper } from "./helperRun";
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
 * computer that runs work - a real helper in this process, with its own
 * home - answers the orders and shows an updater's failure in its words,
 * one too old for them is told to update Infinitary first, and another
 * computer's window that controls this one reads the same list and asks
 * the same Update.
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
/** What Build Mac's agy says when its updater cannot reach its server. */
const AGY_FAILS = "error: download returned HTTP 503";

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
  const kept: Record<string, string | undefined> = {};
  let helper: HelperRun | undefined;
  try {
    const { page } = app;
    await resizeWindow(app.app, page, { width: 1280, height: 900 });

    const invite = () =>
      page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" })).then((i) => i.link);
    // Build Mac runs this version's own helper. Its programs live in a home of its own: Claude
    // Code one patch behind, an agy whose updater fails, and a current Codex. The helper reads
    // them through this process's environment, so it holds that home only while the helper runs.
    const buildHome = scratchDir("infinitary-e2e-build-mac-");
    const buildClaude = join(buildHome, "claude-client");
    const buildAgy = { versionFile: "" };
    updatingAgyHome(
      buildAgy,
      { installed: AGY_INSTALLED, newest: AGY_NEWEST },
      undefined,
      AGY_FAILS,
    )(buildHome);
    const helperEnv = {
      HOME: buildHome,
      INFINITARY_PROGRAM_RELEASES_URL: site.origin,
      INFINITARY_CLAUDE_CLI: writeMockClaudeClient(buildClaude, {
        version: FLOOR,
        updatesTo: CLAUDE_NEWEST,
      }),
      INFINITARY_CODEX_CLI: codexAt(join(buildHome, "codex-cli"), CODEX_NEWEST),
    };
    for (const [name, value] of Object.entries(helperEnv)) {
      kept[name] = process.env[name];
      process.env[name] = value;
    }
    const joined = await joinHome({
      text: await invite(),
      dataDir: join(buildHome, "work"),
      io: { say: () => {}, ask: async () => "yes" },
      device: { name: "Build Mac", user: BUILDER },
      timeoutMs: 5_000,
    });
    if (!joined.ok) throw new Error(joined.reason);
    const buildMacId = joined.grant.deviceId;
    const started = startHelper({
      dataDir: join(buildHome, "work"),
      say: () => {},
      retryMs: [50],
      log: () => {},
    });
    if (!started.ok) throw new Error(started.reason);
    helper = started.run;
    // A computer from before the change cannot be asked, and says so.
    const oldMac = await claimLink(await invite(), { kind: "mac", name: "Old Mac", user: BUILDER });
    peers.push(await connectClient(oldMac, { as: "work", changes: [] }));

    // The notice counts every newer release: Claude Code and agy here and on Build Mac.
    const notice = page.locator("[data-program-updates-notice] button").first();
    await expect(notice).toHaveAccessibleName(m.updateProgramsAvailable({ count: 4 }));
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
    await expect(settings).toContainText(m.updateProgramsCount({ count: 3 }));
    await regionShot(settings, test.info().outputPath("evidence", "settings-programs.png"));
    await page.keyboard.press("Escape");

    // The notice, opened from the keyboard, offers the rest with Update in focus.
    await runFromSearch(app.app, page, "updates.programs");
    const panel = page.locator("[data-program-updates-panel]");
    await expect(panel.locator("#program-updates-title")).toHaveText(
      m.updateProgramsTitle({ count: 2 }),
    );
    const home = panel.locator('[data-program-computer="home"]');
    const build = panel.locator(`[data-program-computer="${buildMacId}"]`);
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
    await expect(build.locator('[data-program="antigravity-cli"]')).toContainText(
      m.updateProgramsNewer({
        name: "Antigravity CLI",
        version: AGY_INSTALLED,
        newest: AGY_NEWEST,
      }),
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
      buildMacId,
      oldMac.deviceId,
    ]);
    await controlling.invoke("inf:program-updates:update", [
      { computers: [{ deviceId: buildMacId }] },
    ]);
    await expect
      .poll(async () => {
        const now = programUpdatesViewSchema.parse(
          await controlling.invoke("inf:program-updates:status", []),
        );
        return now.computers
          .find((computer) => computer.deviceId === buildMacId)
          ?.programs.map((program) => [program.program, program.step]);
      })
      .toEqual([
        ["claude-code", "updated"],
        ["antigravity-cli", "failed"],
        ["codex-cli", undefined],
      ]);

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
    // Build Mac's agy updater failed: its row says so in the updater's own words, and the
    // update stays offered.
    const failed = build.locator('[data-program="antigravity-cli"]');
    await expect(failed).toHaveAttribute("data-step", "failed");
    await expect(failed.locator("[data-program-step]")).toHaveText(m.updateProgramsFailed());
    await expect(failed.locator("[data-program-output]")).toHaveText(AGY_FAILS);
    await expect(notice).toHaveAccessibleName(m.updateProgramsAvailable({ count: 1 }));
    expect(readFileSync(agy.versionFile, "utf8").trim()).toBe(AGY_NEWEST);
    expect(readFileSync(buildAgy.versionFile, "utf8").trim()).toBe(AGY_INSTALLED);
    // The helper ran Build Mac's own Claude Code updater, which left its new version behind.
    expect(readFileSync(join(buildClaude, "updated-version"), "utf8").trim()).toBe(CLAUDE_NEWEST);
    await regionShot(panel, test.info().outputPath("evidence", "notice-updated.png"));
  } finally {
    await helper?.stop();
    for (const [name, value] of Object.entries(kept)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    for (const peer of peers) await peer.close();
    await app.close();
    site.server.close();
  }
});
