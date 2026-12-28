import { spawnSync } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "./helpers/scratchDirs";

// INF-763's approved plan, part phone-line-script: ZM4's phone line takes a phone.yml job only while
// pmset reads AC Power. The captain's direction for the two Macs: and only while nobody is at ZM4,
// by the app's own reading (screen locked or asleep, or five minutes untouched).
// fork/phone-power-check.sh is the machine check runner-up's `agent record-check` runs; it exits 0
// to pass, and its first line is the reason runner-up shows. pmset and osascript are stand-ins on
// PATH printing real readings.

const SCRIPT = resolve("fork/phone-power-check.sh");

// `pmset -g ps` as ZM4 printed it on AC power, and the line it prints first on battery.
const ON_AC =
  "Now drawing from 'AC Power'\n -InternalBattery-0 (id=23199843)\t78%; AC attached; not charging present: true\n";
const ON_BATTERY =
  "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=23199843)\t78%; discharging; 4:37 remaining present: true\n";

// What the check's script printed on ZM4 with someone typing.
const IN_USE = "idle=0 locked=0 asleep=0\n";
const away = (change: string) => IN_USE.replace(new RegExp(`${change.split("=")[0]}=\\d+`), change);
const UNTOUCHED = away("idle=300");

function check(reading: string, presence = UNTOUCHED) {
  const dir = scratchDir("phone-power-check-");
  const pmset = join(dir, "pmset");
  writeFileSync(join(dir, "reading"), reading);
  writeFileSync(pmset, `#!/bin/sh\n[ "$*" = "-g ps" ] || exit 64\ncat "${join(dir, "reading")}"\n`);
  chmodSync(pmset, 0o755);
  const osascript = join(dir, "osascript");
  writeFileSync(join(dir, "presence"), presence);
  writeFileSync(osascript, `#!/bin/sh\ncat > /dev/null\ncat "${join(dir, "presence")}"\n`);
  chmodSync(osascript, 0o755);
  const run = spawnSync("/bin/bash", [SCRIPT], {
    encoding: "utf8",
    env: { PATH: `${dir}:/usr/bin:/bin` },
  });
  return { code: run.status, reason: run.stdout.split("\n")[0] };
}

describe("ZM4's phone power check", () => {
  const passes = { code: 0, reason: "on AC power, nobody at ZM4" };
  const inUse = { code: 1, reason: "ZM4 in use" };

  it("passes on AC power once ZM4 has been untouched for five minutes", () => {
    expect(check(ON_AC)).toEqual(passes);
  });

  it("fails while ZM4 is unlocked, lit and touched within five minutes", () => {
    expect(check(ON_AC, IN_USE)).toEqual(inUse);
    expect(check(ON_AC, away("idle=299"))).toEqual(inUse);
  });

  it("passes at once when the screen locks or sleeps", () => {
    expect(check(ON_AC, away("locked=1"))).toEqual(passes);
    expect(check(ON_AC, away("asleep=1"))).toEqual(passes);
  });

  it("fails when it cannot read whether anyone is there", () => {
    expect(check(ON_AC, "")).toEqual({ code: 1, reason: "could not read whether ZM4 is in use" });
  });

  it("fails on battery power with nobody there, naming it", () => {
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
