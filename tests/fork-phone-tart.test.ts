import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "./helpers/scratchDirs";

// INF-798: ZM4's running virtual Mac keeps it from idle sleep, so a job finishes after ZM4 is
// unplugged (the captain's ask), and plays no sound there (their standing "stay out of the way on
// ZM4"). tart and caffeinate are stand-ins that write down how they were started.

function tart(...args: string[]) {
  const home = scratchDir("phone-tart-");
  const stand = (name: string, body: string) => {
    const path = join(home, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  };
  spawnSync("mkfifo", [join(home, "awake")]);
  // caffeinate runs beside tart, so the stand-in tart reads the pipe to wait for it.
  const caffeinate = stand("caffeinate", `echo "$*" > "$HOME/awake"`);
  const real = stand(
    "real-tart",
    `echo "$$" > "$HOME/pid"; printf '%s\\n' "$@" > "$HOME/started"\n[ "$1" != run ] || cat "$HOME/awake" > "$HOME/held"`,
  );
  const script = stand(
    "tart",
    readFileSync(resolve("fork/phone-tart.sh"), "utf8")
      .replaceAll("/usr/bin/caffeinate", caffeinate)
      .replaceAll("/opt/homebrew/bin/tart", real),
  );
  const run = spawnSync(script, args, {
    env: { HOME: home, PATH: "/usr/bin:/bin" },
    timeout: 10_000,
  });
  const read = (name: string) =>
    existsSync(join(home, name)) ? readFileSync(join(home, name), "utf8").trim() : "";
  return {
    code: run.status,
    started: read("started").split("\n"),
    held: read("held"),
    pid: read("pid"),
  };
}

describe("ZM4's phone line tart", () => {
  it("starts a virtual Mac with no sound, held awake for as long as it runs", () => {
    const sent = tart("run", "--no-graphics", "lane-1");
    expect(sent).toMatchObject({
      code: 0,
      started: ["run", "--no-audio", "--no-graphics", "lane-1"],
    });
    expect(sent.held).toBe(`-i -w ${sent.pid}`);
  });

  it("passes every other call through as it was", () => {
    expect(tart("list", "--format", "json")).toMatchObject({
      code: 0,
      started: ["list", "--format", "json"],
      held: "",
    });
  });
});
