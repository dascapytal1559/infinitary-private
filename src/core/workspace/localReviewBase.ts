import { isAncestor, resolveCommit, reviewDiffBase } from "./changeReading";
import { git } from "./git";
import { landingBranch } from "./localLand";

/**
 * The branch local-only work merges into, as this repository has it. A task
 * can start from origin's copy while this one lacks its commits
 * (`dispatchBase`): those are the project's, never the change's, so origin's
 * copy is named while the version left it later.
 */
export async function localReviewBase(
  repoDir: string,
  headSha: string | null | undefined,
  workingBranch: string | null | undefined,
): Promise<string | undefined> {
  const into = await landingBranch(repoDir, workingBranch).catch(() => "");
  if (!into) return undefined;
  const local = `refs/heads/${into}`;
  const remote = `refs/remotes/origin/${into}`;
  if (!headSha || !(await resolveCommit(repoDir, remote))) return local;
  return (await leftLater(repoDir, headSha, local, remote)) ? remote : local;
}

/**
 * On a computer that runs work, what `localReviewBase` is at the home: the
 * commit a version left the home's branch at (`localBase`), or `base` when
 * the version left that branch later, as work started there from commits of
 * `origin` the home lacks did. `base` is as `reviewChangedFiles`'s
 * `defaultBranch`, undefined for `origin`'s own.
 */
export async function homeReviewBase(
  repoDir: string,
  headSha: string,
  localBase: string,
  base: string | undefined,
  workingBranch: string | null | undefined,
): Promise<string | undefined> {
  const remote = await reviewDiffBase(repoDir, base, workingBranch);
  return (await leftLater(repoDir, headSha, localBase, remote)) ? base : localBase;
}

/** Whether a version left `remote` later than `local`, so `remote` holds more of what it started from. */
async function leftLater(
  repoDir: string,
  headSha: string,
  local: string,
  remote: string,
): Promise<boolean> {
  const leftAt = (ref: string) => git(repoDir, ["merge-base", ref, headSha]).catch(() => null);
  const [here, there] = await Promise.all([leftAt(local), leftAt(remote)]);
  return !!here && !!there && here !== there && (await isAncestor(repoDir, here, there));
}
