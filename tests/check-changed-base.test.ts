import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { changeBase } from "../scripts/check-changed.ts";
import { batchedProject } from "./helpers/batchedProject";

/**
 * INF-9183: `pnpm check:changed` measured a branch rebuilt on an open batch's
 * version from where it left main, so the size headroom refused a file only
 * the batch's own commit had grown, and the branch check, which starts at the
 * batch version, would not. Each case drives real git
 * (tests/helpers/batchedProject.ts).
 */
describe("the base pnpm check:changed measures from", () => {
  it("keeps where the branch left main when no batch or practice version is under it", () => {
    const { git, own, main } = batchedProject();
    git("checkout", "-q", "-b", "inf/own", "origin/main");
    own("src/core/own.ts");
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({ base: main });
  });

  // INF-279: this fork's upstream sync lands on its local main before origin has it, and
  // the check measured a 24-file branch from origin's old main as 5,758 files.
  it("starts at the local main when changes land there and origin's main is behind", () => {
    const { git, own, main } = batchedProject();
    const landed = own("src/core/landed.ts");
    git("checkout", "-q", "-b", "inf/own");
    own("src/core/own.ts");
    expect(git("rev-parse", "origin/main")).toBe(main);
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({ base: landed });
  });

  // INF-849: a worker computer's clone kept its local main 313 commits behind origin's, so
  // the check linted and tested other commits' files as the branch's own.
  it("starts at origin's main when the local main is behind it", () => {
    const { git, own, main } = batchedProject();
    const landed = own("src/core/landed.ts");
    git("push", "-q", "origin", "main");
    git("checkout", "-q", "-b", "inf/own");
    git("branch", "-q", "--force", "main", main);
    own("src/core/own.ts");
    expect(git("rev-parse", "main")).toBe(main);
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({ base: landed });
  });

  it("starts a branch rebuilt on a batch branch's version at that version", () => {
    const { git, own, batch } = batchedProject();
    git("fetch", "-q", "origin", "infinitary-batch/b1");
    git("checkout", "-q", "-b", "inf/on-batch", "origin/infinitary-batch/b1");
    own("src/core/own.ts");
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({ base: batch, batch });
  });

  it("starts a branch rebuilt on a practice version, which only origin names, at that version", () => {
    const { git, own, practice } = batchedProject();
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
    const { root, git, own, batch } = batchedProject();
    git("fetch", "-q", "origin", "refs/infinitary/practice/p1");
    git("checkout", "-q", "-b", "inf/on-practice", "FETCH_HEAD");
    own("src/core/own.ts");
    git("remote", "set-url", "origin", join(root, "gone.git"));
    const found = changeBase(git("rev-parse", "--show-toplevel"));
    expect(found).toMatchObject({ base: batch, batch });
    expect(found.unread).toMatch(/gone\.git/);
  });

  it("asks origin nothing for a branch with no commit of its own", () => {
    const { root, git, main } = batchedProject();
    git("checkout", "-q", "-b", "inf/fresh", "origin/main");
    git("remote", "set-url", "origin", join(root, "gone.git"));
    expect(changeBase(git("rev-parse", "--show-toplevel"))).toEqual({ base: main });
  });
});
