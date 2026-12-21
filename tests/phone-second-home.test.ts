import { execFileSync, spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import { scratchDir } from "./helpers/scratchDirs";

// INF-379: a phone check ended from outside, by an app restart, never stopped its second test home, and one ran on for
// four and a half hours with no parent. Each case kills a real run holding a real second home, which gets no signal.
// Budget: two module runners and one home start, about 7 s alone on a 14-core Mac, and the home's own close.
const module = (path: string) => JSON.stringify(pathToFileURL(resolve(path)).href);

/** A run that starts the second home as a phone part's test home does, says once it is ready and then waits. */
function phoneRun(temp: string) {
  const run = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
const { openModuleRunner } = await import(${module("scripts/moduleRunner.ts")});
const runner = await openModuleRunner();
const { phoneSecondHome } = await runner.import(${JSON.stringify(resolve("tests/helpers/phoneSecondHome.ts"))});
await phoneSecondHome().start();
console.log("the second home is ready");
setInterval(() => {}, 1_000);
`,
    ],
    { env: { ...hostEnv(), TMPDIR: temp }, stdio: ["ignore", "pipe", "inherit"] },
  );
  let output = "";
  run.stdout.on("data", (part) => {
    output += part;
  });
  return { run, output: () => output };
}

/** The second homes whose control file is in this case's own temporary folder. */
const secondHomes = (temp: string) =>
  execFileSync("ps", ["-A", "-ww", "-o", "pid=,command="], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.includes("phoneSecondHomeProcess.ts") && line.includes(temp))
    .map((line) => Number.parseInt(line, 10));

describe.concurrent("a second test home whose phone run is killed", () => {
  it.for([
    ["once it is ready", "the second home is ready"],
    ["while it is still starting", undefined],
  ] as const)(
    "ends and leaves no folder behind: %s",
    { timeout: 90_000 },
    async ([, ready], { expect: check }) => {
      const temp = scratchDir("infinitary-killed-phone-run-");
      const { run, output } = phoneRun(temp);
      try {
        await check.poll(() => secondHomes(temp), { timeout: 45_000 }).toHaveLength(1);
        if (ready) await check.poll(output, { timeout: 45_000 }).toContain(ready);
        run.kill("SIGKILL");
        await check.poll(() => secondHomes(temp), { timeout: 20_000 }).toEqual([]);
        check(readdirSync(temp)).toEqual([]);
      } finally {
        run.kill("SIGKILL");
        for (const pid of secondHomes(temp)) process.kill(pid, "SIGKILL");
      }
    },
  );
});
