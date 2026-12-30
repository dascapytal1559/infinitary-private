import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { compileCommandGuard } from "../scripts/build-git-launcher";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The stand-ins for a few Mac commands on a crewmate's search path
 * (scripts/command-guard.c), each compiled onto a fake that says what it was
 * given and exits 37. The real programs are never run: a call that slipped
 * through would end the session or the programs of whoever runs the test, or
 * ask them for a password.
 *
 * The intent is the captain's two asks. INF-383: a crewmate's
 * `launchctl bootout gui/501/$LABEL` with LABEL empty logged them out, so a
 * bootout that names no program or file, and any reboot, is refused and every
 * other call passes. Then, of macOS asking for a password for sfltool: "I
 * keep getting these. [...] Let's find a sustainable solution." Each refusal
 * is counted, by their rule "Measure before adding a limit".
 *
 * pkill and killall are the bug two crewmates hit: each ended processes by
 * pattern on a shared Mac, so "ending only a task's own process no longer
 * rests on a rule being remembered".
 */
const GUARDED = ["launchctl", "sfltool", "pkill", "killall"] as const;
const guards: Record<string, string> = {};

beforeAll(() => {
  for (const name of GUARDED) {
    const real = join(scratchDir("infinitary-fake-command-"), name);
    writeFileSync(real, `#!/bin/sh\nprintf 'fake'\nprintf ' [%s]' "$@"\nexit 37\n`);
    chmodSync(real, 0o755);
    const guard = join(scratchDir("infinitary-command-guard-"), name);
    compileCommandGuard(guard, real, { universal: false });
    guards[name] = guard;
  }
});

/** Runs a stand-in as a task's shell would: `data` is the app's data folder, so no real count is touched. */
function run(
  name: (typeof GUARDED)[number],
  args: readonly string[],
  data = scratchDir("infinitary-guard-data-"),
) {
  const { status, stdout, stderr } = spawnSync(guards[name] as string, [...args], {
    cwd: data,
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin", INFINITARY_AXI_KEY: join(data, "task-channel", "a1.key") },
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

describe("ending processes by name in a crewmate's shell", () => {
  it.each([
    ["pkill", ["-f", "cat"]], // ended other tasks' work
    ["pkill", ["-f", "sleep 3660"]],
    ["pkill", ["-INT", "-x", "bench"]],
    ["pkill", ["-9", "node"]],
    ["pkill", ["-U", "501"]],
    ["pkill", ["-P", "1", "node"]], // every program whose own parent has ended
    ["pkill", ["-v", "-P", "4242"]], // all but that program's children
    ["pkill", ["node", "-P", "4242"]], // pkill reads options only before its first pattern
    ["killall", ["Dock"]],
    ["killall", ["-9", "node"]],
    ["killall", ["-u", "me", "tccd"]],
    ["killall", ["-m", "v.*"]],
  ] as const)("refuses %s %j, and says how to end the task's own", (name, args) => {
    const { status, stdout, stderr } = run(name, args);
    expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
    expect(stderr).toContain("other tasks and the person run theirs on this computer");
    expect(stderr).toContain("kill <pid> with the number you kept");
  });

  it.each([
    ["pkill", ["-P", "4242"]],
    ["pkill", ["-TERM", "-fP4242,4243", "node"]],
    ["pkill", ["-F", "server.pid"]],
    ["pkill", ["-g", "4242"]],
    ["pkill", ["-0", "node"]],
    ["killall", ["-s", "node"]],
    ["killall", ["-0", "node"]],
    ["killall", ["-l"]],
  ] as const)("runs the real one for %s %j: held to a number, or ending nothing", (name, args) => {
    expect(run(name, args)).toEqual({
      status: 37,
      stdout: `fake${args.map((arg) => ` [${arg}]`).join("")}`,
      stderr: "",
    });
  });
});

describe("the count of refusals", () => {
  it("keeps one line for each refused call in the app's logs, and none for a call that ran", () => {
    const data = scratchDir("infinitary-guard-count-");
    mkdirSync(join(data, "task-channel"));
    const log = join(data, "logs", "refused-commands.log");
    run("launchctl", ["print", "system"], data);
    expect(existsSync(log)).toBe(false);
    run("launchctl", ["bootout", "gui/501/", ""], data);
    run("sfltool", ["dumpbtm"], data);
    const lines = readFileSync(log, "utf8").trimEnd().split("\n");
    expect(lines.map((line) => line.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ /, ""))).toEqual([
      expect.stringMatching(
        /^launchctl \[bootout\] \[gui\/501\/\] \[\] in \/.*infinitary-guard-count-/,
      ),
      expect.stringMatching(/^sfltool \[dumpbtm\] in \/.*infinitary-guard-count-/),
    ]);
  });
});
