import { spawn } from "node:child_process";
import { once } from "node:events";
import { constants, copyFileSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { startingApps } from "./startingApps";

/**
 * The intent: a task's close still ends what the task started, while sparing
 * programs belonging to another macOS app bundle outside the task's folders
 * (INF-241, INF-242). That rests on macOS handing a started program its
 * starter's app even across sessions, and on `proc_pidpath` distinguishing a
 * `.app` bundle executable outside the task's folders from other binaries and
 * in-folder app bundles.
 */
describe.skipIf(process.platform !== "darwin")("macOS's record of a program's app", () => {
  it("gives a detached program the app of the program that started it", async () => {
    const apps = startingApps();
    const own = apps?.of(process.pid);
    expect(own).toBeGreaterThan(1);
    expect(apps?.name(own as number)).not.toBe("");
    const child = spawn("/bin/sleep", ["30"], { detached: true, stdio: "ignore" });
    try {
      await once(child, "spawn");
      expect(apps?.of(child.pid as number)).toBe(own);
    } finally {
      const exited = once(child, "exit");
      child.kill("SIGKILL");
      await exited;
    }
  });

  it("identifies a macOS app bundle executable outside the given folders", async () => {
    const apps = startingApps();
    expect(apps?.isExternalApp?.(process.pid, [])).toBe(false);
    const dir = scratchDir("infinitary-starting-app-");
    const macosDir = join(dir, "Probe.app", "Contents", "MacOS");
    mkdirSync(macosDir, { recursive: true });
    const binary = join(macosDir, "node");
    // Copying an Apple platform binary like /bin/sleep loses its platform signature on Apple
    // Silicon; cloning our own Node binary runs cleanly and reports its bundle path.
    try {
      copyFileSync(process.execPath, binary, constants.COPYFILE_FICLONE);
    } catch {
      copyFileSync(process.execPath, binary);
    }
    const child = spawn(
      binary,
      ["-e", 'process.stdout.write("ready\\n"); setInterval(() => {}, 1000)'],
      {
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    try {
      await once(child.stdout, "data");
      const pid = child.pid as number;
      expect(apps?.isExternalApp?.(pid, [])).toBe(true);
      expect(apps?.isExternalApp?.(pid, [realpathSync(dir)])).toBe(false);
    } finally {
      const exited = once(child, "exit");
      child.kill("SIGKILL");
      await exited;
    }
  });
});
