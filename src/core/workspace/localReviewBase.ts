import { pickBase, reviewDiffBase } from "./changeReading";
import { landingBranch } from "./localLand";

/**
 * The branch local-only work merges into, as this repository has it
 * (`reviewDiffBase`'s `localHead`). Undefined when that branch cannot be
 * named.
 */
export async function localReviewBase(
  repoDir: string,
  headSha: string | null | undefined,
  workingBranch: string | null | undefined,
): Promise<string | undefined> {
  const into = await landingBranch(repoDir, workingBranch).catch(() => "");
  if (!into) return undefined;
  return reviewDiffBase(repoDir, undefined, into, headSha ?? null);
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
  return (await pickBase(repoDir, headSha, localBase, remote)) === remote ? base : localBase;
}
