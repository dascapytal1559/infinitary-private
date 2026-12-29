import { pickBase, reviewDiffBase } from "./changeReading";
import { landingBranch } from "./localLand";

export type LandsLocally = {
  /** Whether a task's change merges into this repository's own copy of that branch, as local-only work does. */
  landsLocally?: (taskId: string) => boolean;
};

/** Both readings below, for the service that knows where each task's work lands. */
export class LocalReviewBases {
  constructor(
    private readonly options: () => LandsLocally & {
      workingBranch?: (repoDir: string, taskId?: string) => string | null | undefined;
    },
  ) {}

  /**
   * `localReviewBase`, undefined for work that opens a pull request. `headSha`, the version to
   * measure, says whose copy of the branch local-only work left last.
   */
  async local(
    repoDir: string,
    taskId: string,
    headSha: string | null | undefined,
  ): Promise<string | undefined> {
    const { landsLocally, workingBranch } = this.options();
    if (!landsLocally?.(taskId)) return undefined;
    return localReviewBase(repoDir, headSha, workingBranch?.(repoDir, taskId));
  }

  /** `homeReviewBase`, on a computer that runs work. */
  home(
    repoDir: string,
    headSha: string,
    localBase: string,
    base: string | undefined,
  ): Promise<string | undefined> {
    const branch = this.options().workingBranch?.(repoDir);
    return homeReviewBase(repoDir, headSha, localBase, base, branch);
  }
}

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
