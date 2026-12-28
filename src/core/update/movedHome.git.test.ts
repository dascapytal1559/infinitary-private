import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { expect, it, onTestFinished, vi } from "vitest";
import { destination, finished, move, oldHome, sh } from "../../../tests/helpers/homeMoveHarness";
import { type HomeCopySystem, placeHomeCopy } from "../helper/homeCopy";
import { type ForkUpdateChecker, noteMovedCheckout } from "./forkUpdates";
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

it("offers and builds the fork's newer main from the checkout the move brought, over the copy in ~/Applications", async () => {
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

  const to = destination();
  // The Mac's own checkout, which its window's copy was built from: the project lands beside it.
  mkdirSync(join(to.homeDir, "Projects", "infinitary"), { recursive: true });
  const landed = join(to.homeDir, "Projects", "infinitary-2");
  const kept = join(to.homeData, "work", "app", "Infinitary.app");
  mkdirSync(resourcesOf(kept), { recursive: true });
  writeFileSync(
    join(resourcesOf(kept), "fork-build.json"),
    JSON.stringify({ commit, repo: checkout, installPath: "/Applications/Infinitary.app" }),
  );
  const placed = join(to.homeDir, "Applications", "Infinitary.app");
  to.incoming = to.incomingAt(
    async () =>
      (await placeHomeCopy({ kept, homeDir: to.homeDir, system, log: () => {} })) === placed,
    undefined,
    undefined,
    (from, landing) => noteMovedCheckout({ kept, placed, dataDir: to.homeData, from, to: landing }),
  );
  const { outgoing, progress } = move(old, to, {
    projects: () => [
      { id: "r1", path: old.project },
      { id: "r2", path: checkout },
    ],
  });
  await outgoing.start("mini");
  expect(await finished(progress)).toMatchObject({ stage: "moved" });

  sh(landed, "config", "user.email", "test@example.com");
  sh(landed, "config", "user.name", "Test");
  sh(landed, "commit", "-q", "--allow-empty", "-m", "newer");
  const newer = sh(landed, "rev-parse", "HEAD");
  const checkerOf = (app: string) => {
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
  };
  const updates = checkerOf(placed);
  const status = await updates.getStatus();
  expect(status.problem).toBeUndefined();
  expect(status).toMatchObject({ latestVersion: newer.slice(0, 7), updateAvailable: true });

  expect(await updates.install({ build: true })).toEqual({ ok: true });
  const handed = `${to.homeData}.fork-builds/handed`;
  await vi.waitFor(async () => expect((await updates.getStatus()).install).toBeDefined(), {
    timeout: 10_000,
  });
  expect(readFileSync(handed, "utf8")).toBe(`${placed}\n${landed}\n`);

  // Any other copy of the build still updates nothing.
  const stray = join(to.homeDir, "Downloads", "Infinitary.app");
  mkdirSync(dirname(stray), { recursive: true });
  cpSync(placed, stray, { recursive: true });
  expect((await checkerOf(stray).getStatus()).problem).toBe(
    m.updateForkElsewhere({ path: "/Applications/Infinitary.app" }),
  );
});
