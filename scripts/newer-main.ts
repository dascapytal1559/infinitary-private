import { execFileSync } from "node:child_process";

const mergeBase = (refs: string[], cwd?: string): string | undefined => {
  try {
    return execFileSync("git", ["merge-base", ...refs], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
};

/** The commit `head` left main at, or undefined in a checkout with no main to compare with. */
export function leftMain(head = "HEAD", cwd?: string): string | undefined {
  // Either copy of main can trail the other: this fork's upstream sync lands on the local
  // main first, and a clone made for crew work never moves its local main. Given both, git
  // answers the newer merge base; it refuses a missing ref, so each is then tried alone.
  return (
    mergeBase([head, "origin/main", "main"], cwd) ??
    mergeBase([head, "origin/main"], cwd) ??
    mergeBase([head, "main"], cwd)
  );
}

/**
 * The base a script's `--base` names. The local main, by name or as the commit `head` left it
 * at (FORK.md, "Checks by day", gives both), means where `head` left the newer copy of main.
 * Any other base stands, and so does a main that cannot be read, which its reader then refuses.
 */
export function givenBase(base: string, head = "HEAD", cwd?: string): string {
  if (base !== "main" && base !== mergeBase([head, "main"], cwd)) return base;
  return leftMain(head, cwd) ?? base;
}
