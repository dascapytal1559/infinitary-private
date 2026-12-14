import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { npmRegistryStandIn, pnpmInstall } from "./helpers/npmRegistryStandIn";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * pnpm leaves out an optional package whose download failed and exits 0: a
 * batch's hosted Linux journeys installed without the Claude SDK's Linux
 * package after npm's registry timed out on it, and the Claude journeys then
 * failed with "Cannot find module". scripts/check-installed-packages.ts runs
 * first in the project's own postinstall and refuses such an install. This
 * runs the project's own pnpm against a stand-in registry publishing a
 * package shaped as the SDK is: a main package whose native part for each
 * platform is an optional package.
 *
 * pnpm also leaves a patched package without its patch and exits 0: after
 * playwright-core's patch changed, an install into a folder already installed
 * copied the core in as published, and every journey then passed without
 * running. The check refuses that install too; this runs the project's own
 * pnpm through the same change against packages shaped as Playwright is.
 */

const repoRoot = join(__dirname, "..");
const script = "scripts/check-installed-packages.ts";

/** The project's own package.json, whose postinstall runs the check first. */
const own = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
  type: string;
  scripts: { postinstall: string };
};

describe(script, () => {
  let folder: string;
  let registry: Awaited<ReturnType<typeof npmRegistryStandIn>> | undefined;

  beforeEach(() => {
    folder = scratchDir("infinitary-installed-packages-");
  });

  afterEach(async () => {
    await registry?.close();
    registry = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  // The project's own pnpm, twice (docs/test-cohorts.md, "Budgets").
  it("refuses an install that left out an optional package it could not download", {
    timeout: 20_000,
  }, async () => {
    const elsewhere = process.platform === "win32" ? "linux" : "win32";
    registry = await npmRegistryStandIn(folder, [
      {
        manifest: {
          name: "sdk",
          version: "1.0.0",
          main: "index.js",
          optionalDependencies: { "sdk-native": "1.0.0", "sdk-other": "1.0.0" },
        },
        files: { "index.js": 'module.exports = require("sdk-native/part");\n' },
      },
      {
        // This platform's native part, which arrives slowly.
        manifest: {
          name: "sdk-native",
          version: "1.0.0",
          os: [process.platform],
          cpu: [process.arch],
        },
        files: { "part.js": "module.exports = 'native';\n", "blob.bin": "x".repeat(64 * 1024) },
        seconds: 1.5,
      },
      {
        // Another platform's, which pnpm skips without downloading it.
        manifest: { name: "sdk-other", version: "1.0.0", os: [elsewhere] },
        files: { "part.js": "module.exports = 'other';\n" },
      },
    ]);
    const project = join(folder, "project");
    // The project's own postinstall starts with the check, which reads the
    // install in the folder it runs in.
    mkdirSync(join(project, "scripts"), { recursive: true });
    cpSync(join(repoRoot, script), join(project, script));
    const manifest = {
      type: own.type,
      dependencies: { sdk: "1.0.0" },
      scripts: { postinstall: own.scripts.postinstall.split("&&")[0]?.trim() },
    };

    // Waits longer than the slow download: the install is whole, and the
    // other platform's skipped package passes the check.
    const whole = await pnpmInstall(folder, registry.registry, manifest, {}, [
      "install",
      "--no-frozen-lockfile",
    ]);
    expect(whole.status, whole.output).toBe(0);
    expect(registry.tarballRequests("sdk-native")).toBe(1);
    expect(registry.tarballRequests("sdk-other")).toBe(0);

    // From that lockfile with an empty store, as a hosted job starts, and
    // waits shorter than the download: pnpm gives up on the native part,
    // leaves it out, and the check refuses the install, naming it.
    rmSync(join(project, "node_modules"), { recursive: true, force: true });
    rmSync(join(folder, "store"), { recursive: true, force: true });
    rmSync(join(folder, "cache"), { recursive: true, force: true });
    const dropped = await pnpmInstall(
      folder,
      registry.registry,
      manifest,
      { pnpm_config_fetch_timeout: "300", pnpm_config_fetch_retries: "1" },
      ["install", "--frozen-lockfile"],
    );
    expect(registry.tarballRequests("sdk-native")).toBe(3);
    expect(dropped.status, dropped.output).not.toBe(0);
    expect(dropped.output).toMatch(/sdk-native \(sdk-native@1\.0\.0[^)]*\), needed by sdk@1\.0\.0/);
  });

  // The project's own pnpm, four times (docs/test-cohorts.md, "Budgets").
  it("refuses an install that left a patched package without its patch", {
    timeout: 10_000,
  }, async () => {
    // Shaped as Playwright is: the test runner the project names, its runner,
    // and the runner's core, which the project patches.
    registry = await npmRegistryStandIn(folder, [
      {
        manifest: { name: "runner-test", version: "1.0.0", dependencies: { runner: "1.0.0" } },
        files: { "index.js": 'module.exports = require("runner");\n' },
      },
      {
        manifest: { name: "runner", version: "1.0.0", dependencies: { "runner-core": "1.0.0" } },
        files: { "index.js": 'module.exports = require("runner-core/core");\n' },
      },
      {
        manifest: { name: "runner-core", version: "1.0.0" },
        files: { "core.js": runnerCore },
      },
    ]);
    const project = join(folder, "project");
    mkdirSync(join(project, "scripts"), { recursive: true });
    mkdirSync(join(project, "patches"), { recursive: true });
    cpSync(join(repoRoot, script), join(project, script));
    writeFileSync(
      join(project, "pnpm-workspace.yaml"),
      "patchedDependencies:\n  runner-core@1.0.0: patches/runner-core@1.0.0.patch\n",
    );
    const patch = join(project, "patches", "runner-core@1.0.0.patch");
    const manifest = {
      type: own.type,
      dependencies: { "runner-test": "1.0.0" },
      scripts: { postinstall: own.scripts.postinstall.split("&&")[0]?.trim() },
    };

    // pnpm names a patched package's folder by its patch file's SHA-256.
    const copyUnder = (patchText: string) =>
      join(
        project,
        "node_modules",
        ".pnpm",
        `runner-core@1.0.0_patch_hash=${createHash("sha256").update(patchText).digest("hex")}`,
      );

    writeFileSync(patch, deadlineTimePatch);
    const whole = await pnpmInstall(folder, registry.registry, manifest, {}, [
      "install",
      "--no-frozen-lockfile",
    ]);
    expect(whole.status, whole.output).toBe(0);

    // The patch changes, as a pull brings a new patch and the lockfile that
    // names it, and the folder installed from the old one installs again:
    // pnpm puts in the core under its new patch and, since the runner the
    // project names is unchanged, never applies the patch. It keeps the copy
    // under the old patch beside it.
    writeFileSync(patch, deadlineTimerPatch);
    const locked = await pnpmInstall(folder, registry.registry, manifest, {}, [
      "install",
      "--lockfile-only",
    ]);
    expect(locked.status, locked.output).toBe(0);
    const unpatched = await pnpmInstall(folder, registry.registry, manifest, {}, [
      "install",
      "--frozen-lockfile",
    ]);
    const core = join(copyUnder(deadlineTimerPatch), "node_modules", "runner-core", "core.js");
    expect(readFileSync(core, "utf8"), "the project's pnpm left the core as published").toBe(
      runnerCore,
    );
    expect(existsSync(copyUnder(deadlineTimePatch))).toBe(true);
    expect(unpatched.status, unpatched.output).not.toBe(0);
    expect(unpatched.output).toContain("pnpm left 1 patched package(s) without its patch");
    expect(unpatched.output).toContain(
      `runner-core@1.0.0 (${basename(copyUnder(deadlineTimerPatch))}) without patches/runner-core@1.0.0.patch`,
    );

    // What the refusal says to run puts the patch in, and the copy under
    // the old patch, still kept, is not read.
    const repaired = await pnpmInstall(folder, registry.registry, manifest, {}, [
      "install",
      "--frozen-lockfile",
      "--force",
    ]);
    expect(repaired.status, repaired.output).toBe(0);
    expect(readFileSync(core, "utf8")).toContain("function deadlineTimer(fire, deadline) {");
    expect(existsSync(copyUnder(deadlineTimePatch))).toBe(true);
  });
});

/** The core's deadline code, as playwright-core 1.62.1 has it. */
const runnerCore = `"use strict";
let _timeShift = 0;
function monotonicTime() {
  return Math.floor((performance.now() + _timeShift) * 1e3) / 1e3;
}
async function raceAgainstDeadline(cb, deadline) {
  let timer;
  return Promise.race([
    cb().then((result) => ({ result, timedOut: false })),
    new Promise((resolve) => {
      if (!deadline)
        return;
      timer = setTimeout(() => resolve({ timedOut: true }), deadline - monotonicTime());
    })
  ]).finally(() => {
    clearTimeout(timer);
  });
}
module.exports = { monotonicTime, raceAgainstDeadline };
`;

/** The project's first patch to the core: deadlines read a load clock when one is installed. */
const deadlineTimePatch = `diff --git a/core.js b/core.js
index 0000000..1111111 100644
--- a/core.js
+++ b/core.js
@@ -3,6 +3,10 @@ let _timeShift = 0;
 function monotonicTime() {
   return Math.floor((performance.now() + _timeShift) * 1e3) / 1e3;
 }
+function deadlineTime() {
+  const clock = globalThis[Symbol.for("infinitary.loadClock")];
+  return clock ? clock.now() : monotonicTime();
+}
 async function raceAgainstDeadline(cb, deadline) {
   let timer;
   return Promise.race([
@@ -16,4 +20,4 @@ async function raceAgainstDeadline(cb, deadline) {
     clearTimeout(timer);
   });
 }
-module.exports = { monotonicTime, raceAgainstDeadline };
+module.exports = { deadlineTime, monotonicTime, raceAgainstDeadline };
`;

/** Its next version: the race's timer runs on the load clock too. */
const deadlineTimerPatch = `diff --git a/core.js b/core.js
index 0000000..2222222 100644
--- a/core.js
+++ b/core.js
@@ -3,6 +3,17 @@ let _timeShift = 0;
 function monotonicTime() {
   return Math.floor((performance.now() + _timeShift) * 1e3) / 1e3;
 }
+function deadlineTime() {
+  const clock = globalThis[Symbol.for("infinitary.loadClock")];
+  return clock ? clock.now() : monotonicTime();
+}
+function deadlineTimer(fire, deadline) {
+  const clock = globalThis[Symbol.for("infinitary.loadClock")];
+  if (clock)
+    return clock.timer(fire, deadline);
+  const timer = setTimeout(fire, deadline - monotonicTime());
+  return { cancel: () => clearTimeout(timer) };
+}
 async function raceAgainstDeadline(cb, deadline) {
   let timer;
   return Promise.race([
@@ -10,10 +21,10 @@ async function raceAgainstDeadline(cb, deadline) {
     new Promise((resolve) => {
       if (!deadline)
         return;
-      timer = setTimeout(() => resolve({ timedOut: true }), deadline - monotonicTime());
+      timer = deadlineTimer(() => resolve({ timedOut: true }), deadline);
     })
   ]).finally(() => {
-    clearTimeout(timer);
+    timer?.cancel();
   });
 }
-module.exports = { monotonicTime, raceAgainstDeadline };
+module.exports = { deadlineTime, deadlineTimer, monotonicTime, raceAgainstDeadline };
`;
