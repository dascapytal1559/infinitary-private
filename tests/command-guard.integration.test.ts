import { spawnSync } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { compileCommandGuard } from "../scripts/build-git-launcher";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The stand-ins for launchctl and sfltool on a crewmate's search path
 * (scripts/command-guard.c), each compiled onto a fake that says what it was
 * given and exits 37. The real programs are never run: a call that slipped
 * through would end the session of whoever runs the test, or ask them for a
 * password.
 *
 * The intent is the captain's two asks. INF-383: a crewmate's
 * `launchctl bootout gui/501/$LABEL` with LABEL empty logged them out, so a
 * bootout that names no program or file, and any reboot, is refused and every
 * other call passes. Then, of macOS asking for a password for sfltool: "I
 * keep getting these. [...] Let's find a sustainable solution."
 */
const guards: Record<string, string> = {};

beforeAll(() => {
  for (const name of ["launchctl", "sfltool"]) {
    const real = join(scratchDir("infinitary-fake-command-"), name);
    writeFileSync(real, `#!/bin/sh\nprintf 'fake'\nprintf ' [%s]' "$@"\nexit 37\n`);
    chmodSync(real, 0o755);
    const guard = join(scratchDir("infinitary-command-guard-"), name);
    compileCommandGuard(guard, real, { universal: false });
    guards[name] = guard;
  }
});

function run(name: "launchctl" | "sfltool", args: readonly string[]) {
  const { status, stdout, stderr } = spawnSync(guards[name] as string, [...args], {
    encoding: "utf8",
  });
  return { status, stdout, stderr };
}

describe("launchctl in a crewmate's shell", () => {
  it.each([
    ["the call that logged the captain out", ["bootout", "gui/501/"]],
    ["a session with no slash after it", ["bootout", "gui/501"]],
    ["an empty name before another slash", ["bootout", "gui/501//"]],
    ["a name launchctl ignores after an empty one", ["bootout", "gui/501//com.example.app"]],
    ["an empty user number", ["bootout", "gui//com.example.app"]],
    ["an empty file", ["bootout", "gui/501", ""]],
    ["several empty files", ["bootout", "gui/501/", "", ""]],
    ["an option in place of a name", ["bootout", "--wait", "gui/501/"]],
    ["an option after the session", ["bootout", "gui/501", "--wait"]],
    ["a user's domain", ["bootout", "user/501"]],
    ["a login's domain", ["bootout", "login/100012/"]],
    ["the system", ["bootout", "system"]],
    ["the system with an empty name", ["bootout", "system/"]],
    ["an empty target", ["bootout", ""]],
    ["no target", ["bootout"]],
  ])("refuses a bootout of %s, and says to name a service", (_what, args) => {
    const { status, stdout, stderr } = run("launchctl", args);
    expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
    expect(stderr).toContain("Name one, such as gui/<uid>/<label>");
  });

  it.each([[["reboot"]], [["reboot", "logout"]], [["reboot", "apps"]], [["reboot", "userspace"]]])(
    "refuses %j",
    (args) => {
      const { status, stdout, stderr } = run("launchctl", args);
      expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
      expect(stderr).toContain("launchctl reboot would");
    },
  );

  it.each([
    [["bootout", "gui/501/com.example.app"]],
    [["bootout", "--wait", "gui/501/com.example.app"]],
    [["bootout", "system/com.example.daemon"]],
    [["bootout", "gui/501", "/Users/me/Library/LaunchAgents/com.example app.plist"]],
    [["bootout", "gui/501/", "", "/tmp/a.plist"]],
    [["bootstrap", "gui/501", "/tmp/a.plist"]],
    [["print", "gui/501/"]],
    [["kickstart", "-k", "gui/501/com.example.app"]],
    [["setenv", "EMPTY", ""]],
    [["list"]],
  ])("runs the real one for %j, with its arguments and exit status", (args) => {
    expect(run("launchctl", args)).toEqual({
      status: 37,
      stdout: `fake${args.map((arg) => ` [${arg}]`).join("")}`,
      stderr: "",
    });
  });
});

describe("sfltool in a crewmate's shell", () => {
  it.each([
    [["dumpbtm"]],
    [["resetbtm"]],
    [["resetlist", "com.apple.LSSharedFileList.RecentDocuments"]],
    [["clear"]],
    [["archive", "-z"]],
  ])("refuses %j, which asks for a password, and says what to read instead", (args) => {
    const { status, stdout, stderr } = run("sfltool", args);
    expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
    for (const instead of ["/Library/LaunchAgents", "/Library/LaunchDaemons", "launchctl print"]) {
      expect(stderr).toContain(instead);
    }
  });

  it.each([[["list-info"]], [["csinfo", "/Applications/Safari.app"]]])(
    "runs the real one for %j, with its arguments and exit status",
    (args) => {
      expect(run("sfltool", args)).toEqual({
        status: 37,
        stdout: `fake${args.map((arg) => ` [${arg}]`).join("")}`,
        stderr: "",
      });
    },
  );
});
