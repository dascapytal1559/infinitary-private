import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { LANE, PROBES } from "../scripts/affected-probes.ts";
import { root } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

// INF-376: run with no --base in a project that lands its changes on the local main and never pushes them,
// the choosers measured from origin's old main, so a 5-file branch listed about 3,190 lines of tests.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** What the choosers import or read besides their own folder; each is the project's own. */
const READ = [
  "node_modules",
  "tsconfig.node.json",
  "tsconfig.web.json",
  "src/shared",
  "tests/helpers",
  "tests/lint",
  "tests/e2e/lanes.ts",
  "tests/e2e/tags.ts",
];

/** A copy of the choosers beside two journeys and two unit tests, whose origin holds only the first commit. */
function project() {
  // Its real path: a chooser runs only when its own path matches the one it was started by.
  const dir = realpathSync(scratchDir("chooser-base-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const put = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const commit = (files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) put(file, text);
    git("add", "--all");
    git("commit", "-q", "-m", "fix: a change");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  cpSync(join(root, "scripts"), join(dir, "scripts"), { recursive: true });
  for (const path of READ) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    symlinkSync(join(root, path), join(dir, path));
  }
  put("package.json", '{ "type": "module" }\n');
  // The probe chooser refuses a project missing a path its groups name.
  for (const path of [...LANE, ...PROBES.flatMap((row) => [...row.files, ...row.paths])]) {
    if (existsSync(join(dir, path))) continue;
    if (path.endsWith("/")) mkdirSync(join(dir, path), { recursive: true });
    else put(path, "");
  }
  const pushed = commit({
    "src/core/meter.test.ts": 'it("reads", () => {});\n',
    "src/core/dial.test.ts": 'it("turns", () => {});\n',
    "tests/e2e/meter.spec.ts": 'test("reads", () => {});\n',
    "tests/e2e/dial.spec.ts": 'test("turns", () => {});\n',
  });
  git("update-ref", "refs/remotes/origin/main", pushed);
  // Landed on the local main and never pushed: a unit test, a journey, a probe and the phone app.
  const landed = commit({
    "src/core/dial.test.ts": 'it("turns back", () => {});\n',
    "tests/e2e/dial.spec.ts": 'test("turns back", () => {});\n',
    "tests/bench-attempt.test.ts": 'it("attempts", () => {});\n',
    "ios/Infinitary/InfinitaryApp/DialScreen.swift": "struct DialScreen {}\n",
  });
  git("checkout", "-q", "-b", "inf/meter");
  commit({
    "src/core/meter.test.ts": 'it("reads the meter", () => {});\n',
    "tests/e2e/meter.spec.ts": 'test("reads the meter", () => {});\n',
  });
  // journey-runs.ts starts Playwright through pnpm; the rounds it plans are what is read here.
  const bin = scratchDir("chooser-base-bin-");
  writeFileSync(join(bin, "pnpm"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(bin, "pnpm"), 0o755);
  const choose = (script: string, ...args: string[]) =>
    spawnSync(process.execPath, [`scripts/${script}`, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        GITHUB_STEP_SUMMARY: "",
        PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
    });
  return { git, landed, choose };
}

describe("a chooser run with no --base where changes land on the local main", () => {
  let at: ReturnType<typeof project>;
  beforeAll(() => {
    at = project();
  });

  it("repeats only the unit test the branch edits", () => {
    const { stdout, stderr } = at.choose("unit-repeats.ts");
    expect(stdout, stderr).toContain("`src/core/meter.test.ts`");
    expect(stdout).not.toContain("dial");
  });

  it("lists only the journey the branch edits", () => {
    const { stdout, stderr } = at.choose("affected-journeys.ts");
    expect(stdout.trim().split("\n"), stderr).toEqual(["tests/e2e/meter.spec.ts"]);
  });

  it("lists no probe for a branch that reaches none", () => {
    const { stdout, stderr } = at.choose("affected-probes.ts");
    expect(stdout.trim(), stderr).toBe(
      `No probe covers what this change edits since ${at.landed}.`,
    );
  });

  it("asks for no phone check for a branch that leaves the phone apps alone", () => {
    const { stdout, stderr } = at.choose("affected-phone.ts");
    expect(stdout.split("\n"), stderr).toContain("devices=[]");
  });

  it("repeats only the journey the branch edits of those it is given", () => {
    const { stdout, stderr } = at.choose(
      "journey-runs.ts",
      "--files",
      "tests/e2e/meter.spec.ts tests/e2e/dial.spec.ts",
    );
    const repeated = stdout
      .split("\n")
      .filter((line) => line.startsWith("{"))
      .map((line) => JSON.parse(line) as { round?: number; files?: string[] })
      .filter((line) => (line.round ?? 1) > 1)
      .flatMap((line) => line.files);
    expect([...new Set(repeated)], stderr).toEqual(["tests/e2e/meter.spec.ts"]);
  });
});

it("refuses rather than choosing nothing in a checkout with no main to compare with", () => {
  const { git, choose } = project();
  git("update-ref", "-d", "refs/remotes/origin/main");
  git("branch", "-q", "-D", "main");
  const { status, stderr } = choose("unit-repeats.ts");
  expect(status, stderr).toBe(1);
  expect(stderr).toContain("base origin/main cannot be read");
});

it("still counts the unpushed commits of main when main is the version named", () => {
  const { choose } = project();
  const { stdout, stderr } = choose("affected-journeys.ts", "--head", "main");
  expect(stdout.trim().split("\n"), stderr).toEqual(["tests/e2e/dial.spec.ts"]);
});
