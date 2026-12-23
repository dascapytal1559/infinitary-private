import { spawnSync } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "./helpers/scratchDirs";

// INF-763's approved plan, part phone-line-script, as its review's answer moved it onto runner-up:
// ZM4's phone line takes a phone.yml job only while pmset reads AC Power. fork/phone-power-check.sh
// is the machine check runner-up's `agent record-check` runs; it exits 0 to pass, and its first line
// is the reason runner-up shows. pmset is a stand-in on PATH printing real readings.

const SCRIPT = resolve("fork/phone-power-check.sh");

// `pmset -g ps` as ZM4 printed it on AC power, and the line it prints first on battery.
const ON_AC =
  "Now drawing from 'AC Power'\n -InternalBattery-0 (id=23199843)\t78%; AC attached; not charging present: true\n";
const ON_BATTERY =
  "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=23199843)\t78%; discharging; 4:37 remaining present: true\n";

function check(reading: string) {
  const dir = scratchDir("phone-power-check-");
  const pmset = join(dir, "pmset");
  writeFileSync(join(dir, "reading"), reading);
  writeFileSync(pmset, `#!/bin/sh\n[ "$*" = "-g ps" ] || exit 64\ncat "${join(dir, "reading")}"\n`);
  chmodSync(pmset, 0o755);
  const run = spawnSync("/bin/bash", [SCRIPT], {
    encoding: "utf8",
    env: { PATH: `${dir}:/usr/bin:/bin` },
  });
  return { code: run.status, reason: run.stdout.split("\n")[0] };
}

describe("ZM4's phone power check", () => {
  it("passes on AC power", () => {
    expect(check(ON_AC)).toEqual({ code: 0, reason: "on AC power" });
  });

  it("fails on battery power, naming it", () => {
    expect(check(ON_BATTERY)).toEqual({ code: 1, reason: "on battery power" });
  });

  it("fails when pmset names no power source", () => {
    expect(check("")).toEqual({ code: 1, reason: "pmset named no power source" });
  });

  it("prints a login agent that records the check through runner-up every 15 seconds", () => {
    const run = spawnSync("/bin/bash", [SCRIPT, "agent", "--runner-up", "/opt/ru/runner-up"], {
      encoding: "utf8",
    });
    expect(run.status).toBe(0);
    const args = run.stdout
      .match(/<array>([\s\S]*?)<\/array>/)?.[1]
      ?.match(/<string>[^<]*<\/string>/g)
      ?.map((tag) => tag.slice("<string>".length, -"</string>".length));
    expect(args).toEqual([
      "/opt/ru/runner-up",
      "agent",
      "record-check",
      "--timeout",
      "10s",
      "--",
      "/bin/bash",
      SCRIPT,
    ]);
    expect(run.stdout).toMatch(/<key>StartInterval<\/key>\s*<integer>15<\/integer>/);
  });
});
