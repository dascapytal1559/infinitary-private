import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { changeBase, leftForkMain } from "../scripts/check-changed.ts";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * INF-9183: `pnpm check:changed` measured a branch rebuilt on an open batch's
 * version from where it left main, so the size headroom refused a file only
 * the batch's own commit had grown, and the branch check, which starts at the
 * batch version, would not. Each case drives real git: a scratch origin holds
 * main, two batch branches and a practice version under
 * `refs/infinitary/practice/`, and a crewmate's clone builds on them as the
 * batch line's rebuild wake says.
 */
function project() {
  const root = scratchDir("infinitary-check-changed-base-");
  const origin = join(root, "origin.git");
  const gitIn =
    (cwd: string) =>
    (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
  const commitIn = (cwd: string, file: string, text: string, message: string) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), text);
    gitIn(cwd)("add", "--all");
    gitIn(cwd)("commit", "-q", "-m", message);
    return gitIn(cwd)("rev-parse", "HEAD");
  };
  gitIn(root)("init", "-q", "--bare", "-b", "main", origin);
  const maker = join(root, "maker");
  mkdirSync(maker);
  const make = gitIn(maker);
  make("init", "-q", "-b", "main");
  make("remote", "add", "origin", origin);
  const main = commitIn(
    maker,
    "src/core/pairing.ts",
    "export const pairing = 1;\n",
    "chore: start",
  );
  make("push", "-q", "origin", "main");
  const batch = commitIn(
    maker,
    "src/core/pairing.ts",
    "export const pairing = 2;\n",
    "fix: a batch member",
  );
  make("push", "-q", "origin", "HEAD:refs/heads/infinitary-batch/b1");
  const practice = commitIn(
    maker,
    "src/core/cards.ts",
    "export const cards = 1;\n",
    "fix: the change ahead in line",
  );
  make("push", "-q", "origin", "HEAD:refs/infinitary/practice/p1");
  make("checkout", "-q", "-b", "other", "main");
  commitIn(maker, "src/core/other.ts", "export const other = 1;\n", "fix: another batch");
  make("push", "-q", "origin", "HEAD:refs/heads/infinitary-batch/b2");
  const work = join(root, "work");
  gitIn(root)("clone", "-q", origin, work);
  const git = gitIn(work);
  const own = (file: string) =>
    commitIn(work, file, "export const own = 1;\n", "fix: the branch's own change");
  return { root, git, own, main, batch, practice, make, commitIn, maker };
}

describe("the base pnpm check:changed measures from", () => {
  it("keeps where the branch left main when no batch or practice version is under it", () => {
    const { git, own, main } = project();
    git("checkout", "-q", "-b", "inf/own", "origin/main");
    own("src/core/own.ts");
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({ base: main });
  });

  // INF-279: this fork lands changes on its local main and origin's stays behind, so
  // the check measured a 24-file branch from origin's old main as 5,758 files.
  it("starts at the local main when changes land there and origin's main is behind", () => {
    const { git, own, main } = project();
    const landed = own("src/core/landed.ts");
    git("checkout", "-q", "-b", "inf/own");
    own("src/core/own.ts");
    expect(git("rev-parse", "origin/main")).toBe(main);
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({ base: landed });
  });

  it("starts a branch rebuilt on a batch branch's version at that version", () => {
    const { git, own, batch } = project();
    git("fetch", "-q", "origin", "infinitary-batch/b1");
    git("checkout", "-q", "-b", "inf/on-batch", "origin/infinitary-batch/b1");
    own("src/core/own.ts");
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({ base: batch, batch });
  });

  it("starts a branch rebuilt on a practice version, which only origin names, at that version", () => {
    const { git, own, practice } = project();
    git("fetch", "-q", "origin", "refs/infinitary/practice/p1");
    expect(git("for-each-ref", "refs/infinitary/")).toBe("");
    git("checkout", "-q", "-b", "inf/on-practice", "FETCH_HEAD");
    own("src/core/own.ts");
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({
      base: practice,
      batch: practice,
    });
  });

  it("falls back to the batch branches the copy holds when origin cannot be listed, and says why", () => {
    const { root, git, own, batch } = project();
    git("fetch", "-q", "origin", "refs/infinitary/practice/p1");
    git("checkout", "-q", "-b", "inf/on-practice", "FETCH_HEAD");
    own("src/core/own.ts");
    git("remote", "set-url", "origin", join(root, "gone.git"));
    const found = changeBase(git("rev-parse", "--show-toplevel"));
    expect(found).toMatchObject({ base: batch, batch });
    expect(found.unread).toMatch(/gone\.git/);
  });

  it("asks origin nothing for a branch with no commit of its own", () => {
    const { root, git, main } = project();
    git("checkout", "-q", "-b", "inf/fresh", "origin/main");
    git("remote", "set-url", "origin", join(root, "gone.git"));
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({ base: main });
  });
});

/**
 * INF-402's approved plan, "Stop release notes and help-site pages for fork
 * changes": a change that lands on the fork's main is asked for no release
 * note, and one offered upstream still is.
 */
describe("the changes pnpm check:changed asks a release note of", () => {
  // INF-539: the fork's main is pushed to origin after each merge, and the check
  // asked a note of every branch cut from a commit already pushed.
  it.each([
    ["not pushed yet", false],
    ["already pushed to origin", true],
  ])("asks none of a branch cut from the fork's main, %s", (_, pushed) => {
    const { root, git, own } = project();
    own("FORK.md");
    const landed = own("src/core/landed.ts");
    if (pushed) git("push", "-q", "origin", "main");
    git("checkout", "-q", "-b", "inf/own");
    own("src/core/own.ts");
    expect(git("rev-parse", "origin/main") === landed).toBe(pushed);
    expect(leftForkMain(landed, join(root, "work"))).toBe(true);
  });

  it("asks one of a branch cut from origin's main where origin is upstream's", () => {
    const { root, git, own, main } = project();
    own("FORK.md");
    git("checkout", "-q", "-b", "inf/own", "origin/main");
    own("src/core/own.ts");
    expect(leftForkMain(main, join(root, "work"))).toBe(false);
  });

  it("asks one of a branch cut from upstream's main, which the local main has merged", () => {
    const { root, git, own, commitIn, make, maker } = project();
    make("checkout", "-q", "main");
    make("reset", "-q", "--hard", "origin/main");
    const upstreams = commitIn(
      maker,
      "src/core/up.ts",
      "export const up = 1;\n",
      "fix: upstream's",
    );
    git("remote", "add", "upstream", maker);
    git("fetch", "-q", "upstream");
    own("FORK.md");
    git("merge", "-q", "--no-ff", "-m", "chore: sync", "upstream/main");
    git("checkout", "-q", "-b", "inf/offered", "upstream/main");
    own("src/core/own.ts");
    expect(leftForkMain(upstreams, join(root, "work"))).toBe(false);
  });

  it("asks one of a branch rebuilt on a batch's version, which no main holds", () => {
    const { root, git, own, batch } = project();
    git("fetch", "-q", "origin", "infinitary-batch/b1");
    git("checkout", "-q", "-b", "inf/on-batch", "origin/infinitary-batch/b1");
    own("src/core/own.ts");
    expect(leftForkMain(batch, join(root, "work"))).toBe(false);
  });
});
