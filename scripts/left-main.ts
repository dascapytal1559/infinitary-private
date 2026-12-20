import { execFileSync } from "node:child_process";

// Its stderr rides a failure's message, so a probe that misses prints nothing.
const git = (args: string[], cwd?: string) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/**
 * The commit `head` left main at: its newest merge base with main, as origin
 * holds it or as this copy does. Both mains count because either can be the
 * stale one: a project that lands changes on its local main leaves origin's
 * behind, and one that lands them on origin leaves the local one.
 */
function leftMain(head: string, cwd?: string): string | undefined {
  // Given both, git answers the best common ancestor of the head with either, and fails if one is missing.
  const mains = [["origin/main", "main"], ["origin/main"], ["main"]];
  // For main itself the local ref is the head, which would count its unpushed commits as no change at all.
  if ((head === "HEAD" ? git(["branch", "--show-current"], cwd) : head) === "main") mains.shift();
  for (const refs of mains) {
    try {
      return git(["merge-base", head, ...refs], cwd);
    } catch {
    }
  }
  return undefined;
}

/**
 * The commit the branch grew from, or HEAD's own commit in a checkout with no
 * main to compare with, such as the main check's one-commit checkout of a
 * push, where nothing is committed since.
 */
export function baseRef(cwd?: string): string {
  return leftMain("HEAD", cwd) ?? git(["rev-parse", "HEAD"], cwd);
}

/**
 * The base a chooser measures `head` from when it is given none. With no main
 * to compare with it stays `origin/main`, which the chooser cannot read, so it
 * refuses or runs everything; HEAD's own commit would choose nothing.
 */
export function chooserBase(head = "HEAD", cwd?: string): string {
  return leftMain(head, cwd) ?? "origin/main";
}
