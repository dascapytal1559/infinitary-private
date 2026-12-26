import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { givenBase } from "../scripts/newer-main.ts";
import { batchedProject } from "./helpers/batchedProject";
import { root } from "./helpers/releaseWorkflows";

/**
 * INF-1089: FORK.md, "Checks by day", gives the test choosers `--base main`,
 * and a worker computer's clone never moves its local main, so a 5-file
 * branch there counted 1,318 test files as its own. Each case drives real git
 * (tests/helpers/batchedProject.ts).
 */
vi.setConfig({ testTimeout: 15_000 });

const JOURNEY_SCRIPTS = [
  "affected-journeys.ts",
  "newer-main.ts",
  "screen-journeys.ts",
  "window-messages.ts",
];

/** A worker's clone: another change is on origin's main, and the local main has not moved. */
function workerClone(another: string, own: string) {
  const project = batchedProject();
  const { git, main } = project;
  const landed = project.own(another);
  git("push", "-q", "origin", "main");
  git("checkout", "-q", "-b", "inf/own");
  git("branch", "-q", "--force", "main", main);
  project.own(own);
  return { git, main, landed, dir: git("rev-parse", "--show-toplevel") };
}

describe("a test chooser given the local main on a computer whose local main is stale", () => {
  it("repeats only the branch's own edited test files", () => {
    const { dir, landed } = workerClone("tests/landed.test.ts", "tests/own.test.ts");
    const said = execFileSync(
      process.execPath,
      ["scripts/unit-repeats.ts", "--owed", "--root", dir, "--base", "main"],
      { cwd: root, encoding: "utf8" },
    );
    expect(said.trim().split("\n")).toEqual([
      `Edited test files since ${landed}, 3 rounds in CI:`,
      "- `tests/own.test.ts`",
    ]);
  });

  it("requests only the branch's own edited journeys", () => {
    const { dir } = workerClone("tests/e2e/landed.spec.ts", "tests/e2e/own.spec.ts");
    mkdirSync(join(dir, "scripts"));
    for (const script of JOURNEY_SCRIPTS)
      copyFileSync(join(root, "scripts", script), join(dir, "scripts", script));
    symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
    const request = execFileSync(
      process.execPath,
      ["scripts/affected-journeys.ts", "--request", "--base", "main", "--json"],
      { cwd: dir, encoding: "utf8" },
    );
    expect(Object.keys(JSON.parse(request))).toEqual(["tests/e2e/own.spec.ts"]);
  });
});

describe("the base a script is given", () => {
  it("is where the branch left origin's main when it names the stale commit the branch left the local main at", () => {
    const { git, dir, main, landed } = workerClone("src/core/landed.ts", "src/core/own.ts");
    expect(git("merge-base", "HEAD", "main")).toBe(main);
    expect(givenBase(main, undefined, dir)).toBe(landed);
  });

  it("is where the branch left the local main when origin's main is behind it", () => {
    const { git, own, main } = batchedProject();
    const landed = own("src/core/landed.ts");
    git("checkout", "-q", "-b", "inf/own");
    own("src/core/own.ts");
    expect(git("rev-parse", "origin/main")).toBe(main);
    expect(givenBase("main", undefined, git("rev-parse", "--show-toplevel"))).toBe(landed);
  });

  it("stands when it names anything else", () => {
    const { git, dir } = workerClone("src/core/landed.ts", "src/core/own.ts");
    const own = git("rev-parse", "HEAD");
    expect(givenBase(own, undefined, dir)).toBe(own);
    expect(givenBase("origin/main", undefined, dir)).toBe("origin/main");
  });

  it("stands when no copy of main can be read, so the chooser refuses it", () => {
    const { git } = batchedProject();
    git("checkout", "-q", "--detach");
    git("branch", "-q", "-D", "main");
    git("update-ref", "-d", "refs/remotes/origin/main");
    expect(givenBase("main", undefined, git("rev-parse", "--show-toplevel"))).toBe("main");
  });
});
