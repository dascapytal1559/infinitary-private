import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "./helpers/scratchDirs";

// INF-798, the captain's approval of the Mac mini's key for the phone line only:
// fork/phone-key.sh is that key's forced command on ZM4. It runs the runner-up calls the phone
// line makes and nothing else, and logs what it refuses. runner-up is a stand-in that writes down
// the words it was started with.

const SCRIPT = resolve("fork/phone-key.sh");

// A job's call as ZM4's process list showed it, quoted as runner-up writes it over SSH.
const RUN_WORDS = [
  ...["agent", "run", "--provider", "tart", "--place", "zm4-1", "--cores", "6"],
  ...["--memory", "16384", "--boot-timeout", "300", "--image", "infinitary-lane"],
  ...["--guest-check", "30", "--tool-cache", "/Users/admin/tool-cache"],
];
const overSsh = (words: string[]) =>
  [".local/bin/runner-up", ...words].map((w) => `'${w}'`).join(" ");
const RUN = overSsh(RUN_WORDS);

function send(call: string | undefined) {
  const home = scratchDir("phone-key-");
  mkdirSync(join(home, ".local/bin"), { recursive: true });
  mkdirSync(join(home, "Library/Logs"), { recursive: true });
  const standIn = join(home, ".local/bin/runner-up");
  writeFileSync(standIn, `#!/bin/sh\nprintf '%s\\n' "$@" > "$HOME/started"\n`);
  chmodSync(standIn, 0o755);
  const run = spawnSync(SCRIPT, [], {
    cwd: home,
    encoding: "utf8",
    env: {
      HOME: home,
      PATH: "/usr/bin:/bin",
      ...(call === undefined ? {} : { SSH_ORIGINAL_COMMAND: call }),
    },
  });
  const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
  return {
    code: run.status,
    started: read(join(home, "started")).split("\n").filter(Boolean),
    log: read(join(home, "Library/Logs/infinitary-fork-phone-key.log")),
    escaped: existsSync(join(home, "escaped")),
  };
}

describe("ZM4's phone line key", () => {
  it.each([
    ["a job", RUN_WORDS],
    ["the version", ["version"]],
    ["the check's result", ["agent", "check"]],
    ["the virtual Macs", ["agent", "vms"]],
    ["the free memory", ["agent", "memory"]],
    ["the free disk", ["agent", "disk"]],
    ["the probe", ["agent", "probe"]],
    ["a clean", ["agent", "clean", "--provider", "tart", "--place", "zm4-1"]],
    ["a reconnect", ["agent", "attach", "--place", "zm4-1"]],
  ])("starts runner-up for %s", (_name, words) => {
    expect(send(overSsh(words))).toMatchObject({ code: 0, started: words, log: "" });
  });

  it.each([
    ["a plain shell command", "touch escaped"],
    ["no command, which asks for a shell", undefined],
    ["record-check", overSsh(["agent", "record-check", "--", "/usr/bin/touch", "escaped"])],
    ["measure", overSsh(["agent", "measure", "--", "/usr/bin/touch", "escaped"])],
    ["a job on the host provider", RUN.replace("'tart'", "'host'")],
    ["a job on another image", RUN.replace("infinitary-lane", "ghcr.io/other/image")],
    ["a job bigger than ZM4's size", RUN.replace("'6'", "'7'")],
    ["a job with more memory than ZM4's size", RUN.replace("'16384'", "'32768'")],
    ["a number that is a command", RUN.replace("'300'", "'$(touch escaped)'")],
    ["a job that lets forks in", `${RUN} '--allow-forks'`],
    ["a job followed by a command", `${RUN}; touch escaped`],
    ["a job followed by a second line", `${RUN}\ntouch escaped`],
    ["an allowed call followed by a command", `${overSsh(["version"])}; touch escaped`],
    ["an allowed call with another argument", overSsh(["agent", "check", "--help"])],
  ])("refuses %s", (_name, call) => {
    const sent = send(call);
    expect(sent).toMatchObject({ code: 126, started: [], escaped: false });
    expect(sent.log.split("\n")).toEqual([expect.stringContaining(" refused: "), ""]);
  });

  it("logs the refused words", () => {
    expect(send("cat /etc/hosts").log).toContain("refused: cat\\ /etc/hosts");
  });
});
