import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { expect, it, onTestFinished, vi } from "vitest";
import { destination, finished, move, oldHome, sh } from "../../../tests/helpers/homeMoveHarness";
import { type HomeCopySystem, placeHomeCopy } from "../helper/homeCopy";
import { type ForkUpdateChecker, startMovedHome } from "./forkUpdates";
import { createInstalledUpdateChecker } from "./updateChecker";

// INF-1323: after the first mate moves to another Mac on a build of the fork, it runs from the
// copy placed in that account's ~/Applications and keeps updating itself to the fork's newer
// builds, which Settings, General, Version offers (FORK.md, "Updating itself").

// The move's git runs at the test run's own priority (docs/test-cohorts.md, "Budgets").
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

vi.setConfig({ testTimeout: 30_000 });

/** Stands in for `ditto`, `xattr` and `plutil`, so the test runs off a Mac too. */
const system: HomeCopySystem = {
  copy: async (from, to) => cpSync(from, to, { recursive: true }),
  mark: async () => {},
  version: async () => "0.8.22",
  receipt: async () => "unknown",
};

/** The build script of a commit, keeping what it was handed in place of a build. */
const GO_LIVE = `#!/usr/bin/env bash
while [ $# -gt 0 ]; do
  case "$1" in --repo) repo=$2 ;; --into) into=$2 ;; esac
  shift
done
printf '%s\\n%s\\n' "$FORK_INSTALL_PATH" "$repo" >"$into/../handed"
mkdir -p "$into/Infinitary.app"
`;

const resourcesOf = (app: string) => join(app, "Contents", "Resources");

type Mac = ReturnType<typeof destination>;

/** Moves a first mate whose checkout of the fork is a project to `to`, starting it there from the copy `copyOf` answers. */
async function moveTo(
  to: Mac,
  copyOf: (sealed: { commit: string; repo: string }) => Promise<string>,
  starts = true,
) {
  const old = oldHome();
  const checkout = join(old.homeDir, "Projects", "infinitary");
  mkdirSync(join(checkout, "fork"), { recursive: true });
  sh(checkout, "init", "-q", "-b", "main");
  sh(checkout, "config", "user.email", "test@example.com");
  sh(checkout, "config", "user.name", "Test");
  writeFileSync(join(checkout, "fork", "go-live.sh"), GO_LIVE);
  chmodSync(join(checkout, "fork", "go-live.sh"), 0o755);
  sh(checkout, "add", ".");
  sh(checkout, "commit", "-q", "-m", "installed");
  const commit = sh(checkout, "rev-parse", "HEAD");
  // That Mac has a checkout of its own at the same place, so the project lands beside it.
  const own = join(to.homeDir, "Projects", "infinitary");
  mkdirSync(dirname(own), { recursive: true });
  sh(dirname(own), "clone", "-q", checkout, own);

  to.incoming = to.incomingAt(async (landed = []) => {
    const app = await copyOf({ commit, repo: checkout });
    const executable = join(app, "Contents", "MacOS", "Infinitary");
    return startMovedHome(
      { executable, dataDir: to.homeData, landed, log: () => {} },
      async () => starts,
    );
  });
  const { outgoing, progress } = move(old, to, {
    projects: () => [
      { id: "r1", path: old.project },
      { id: "r2", path: checkout },
    ],
  });
  await outgoing.start("mini");
  expect(await finished(progress)).toMatchObject({ stage: starts ? "moved" : "failed" });
  return { own, landed: `${own}-2` };
}

/** A commit on `checkout`'s main, as a merge there leaves it. */
function mergeInto(checkout: string): string {
  sh(checkout, "config", "user.email", "test@example.com");
  sh(checkout, "config", "user.name", "Test");
  sh(checkout, "commit", "-q", "--allow-empty", "-m", "newer");
  return sh(checkout, "rev-parse", "HEAD");
}

function buildAt(app: string, build: { commit: string; repo: string; installPath: string }) {
  mkdirSync(resourcesOf(app), { recursive: true });
  writeFileSync(join(resourcesOf(app), "fork-build.json"), JSON.stringify(build));
}

function updatesOf(to: Mac, app: string) {
  const checker = createInstalledUpdateChecker({
    app: {
      version: "0.8.22",
      packaged: true,
      userDataDir: to.homeData,
      resourcesDir: resourcesOf(app),
      platform: "darwin",
    },
    openExternal: () => {},
    env: {},
  });
  onTestFinished(() => (checker as Partial<ForkUpdateChecker>).dispose?.());
  return checker;
}

it("offers and builds the fork's newer main from the checkout the move brought, over the copy in ~/Applications", async () => {
  const to = destination();
  const placed = join(to.homeDir, "Applications", "Infinitary.app");
  const { landed } = await moveTo(to, async (sealed) => {
    const kept = join(to.homeData, "work", "app", "Infinitary.app");
    buildAt(kept, { ...sealed, installPath: "/Applications/Infinitary.app" });
    expect(await placeHomeCopy({ kept, homeDir: to.homeDir, system, log: () => {} })).toBe(placed);
    return placed;
  });
  const newer = mergeInto(landed);

  const updates = updatesOf(to, placed);
  const status = await updates.getStatus();
  expect(status.problem).toBeUndefined();
  expect(status).toMatchObject({ latestVersion: newer.slice(0, 7), updateAvailable: true });

  expect(await updates.install({ build: true })).toEqual({ ok: true });
  await vi.waitFor(async () => expect((await updates.getStatus()).install).toBeDefined(), {
    timeout: 10_000,
  });
  const handed = `${to.homeData}.fork-builds/handed`;
  expect(readFileSync(handed, "utf8")).toBe(`${placed}\n${landed}\n`);

  // Any other copy of the build still updates nothing.
  const stray = join(to.homeDir, "Downloads", "Infinitary.app");
  mkdirSync(dirname(stray), { recursive: true });
  cpSync(placed, stray, { recursive: true });
  expect((await updatesOf(to, stray).getStatus()).problem).toBe(
    m.updateForkElsewhere({ path: "/Applications/Infinitary.app" }),
  );
});

/** The app a Mac already has at `installed`, built there from its own checkout. */
const installedFrom =
  (to: Mac, installed: string) =>
  async ({ commit }: { commit: string }) => {
    const repo = join(to.homeDir, "Projects", "infinitary");
    buildAt(installed, { commit, repo, installPath: installed });
    return installed;
  };

// The review of INF-1323: a Mac the first mate moves back to starts it from the app installed
// there, whose record still names that Mac's own checkout, where later merges no longer land.
it("offers the main of the checkout a move back brought, not of the one the installed app was built from", async () => {
  const to = destination();
  const installed = join(to.root, "Applications", "Infinitary.app");
  const { own, landed } = await moveTo(to, installedFrom(to, installed));
  const newer = mergeInto(landed);
  expect(await updatesOf(to, installed).getStatus()).toMatchObject({
    latestVersion: newer.slice(0, 7),
    updateAvailable: true,
  });

  // A later build, made here, says itself which checkout it follows.
  const later = mergeInto(own);
  buildAt(installed, { commit: later, repo: own, installPath: installed });
  const next = mergeInto(own);
  expect(await updatesOf(to, installed).getStatus()).toMatchObject({
    latestVersion: next.slice(0, 7),
    updateAvailable: true,
  });
});

// The review of INF-1323: a move whose first mate does not start is undone, its project folders
// deleted, and the Mac's own app goes on updating as before it.
it("follows the installed app's own checkout again after a move back that is undone", async () => {
  const to = destination();
  const installed = join(to.root, "Applications", "Infinitary.app");
  const { own, landed } = await moveTo(to, installedFrom(to, installed), false);
  expect(existsSync(landed)).toBe(false);

  const newer = mergeInto(own);
  expect(await updatesOf(to, installed).getStatus()).toMatchObject({
    latestVersion: newer.slice(0, 7),
    updateAvailable: true,
  });
});
