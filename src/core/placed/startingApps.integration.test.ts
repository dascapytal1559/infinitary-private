import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import { startingApps } from "./startingApps";

/**
 * The intent: a task's close still ends what the task started. That rests on
 * macOS handing a started program its starter's app, even one in a session of
 * its own, so the close never reads such a program as another app's.
 */
describe.skipIf(process.platform !== "darwin")("macOS's record of a program's app", () => {
  it("gives a detached program the app of the program that started it", async () => {
    const apps = startingApps();
    const own = apps?.of(process.pid);
    expect(own).toBeGreaterThan(1);
    expect(apps?.name(own as number)).not.toBe("");
    const child = spawn("/bin/sleep", ["30"], { detached: true, stdio: "ignore" });
    try {
      await new Promise((started) => child.once("spawn", started));
      expect(apps?.of(child.pid as number)).toBe(own);
    } finally {
      child.kill("SIGKILL");
    }
  });
});
