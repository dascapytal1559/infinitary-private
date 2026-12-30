import type { TaskRecord } from "../storage/taskRecords";
import { commitOf } from "../workspace/bundles";
import { git } from "../workspace/git";
import type { WorkspaceService } from "../workspace/workspaceService";

/**
 * The commit a local-only version left this Mac's branch at. The computer
 * it was made on may hold none of the commits merged here since origin's
 * branch, but always holds this one, since the version builds on it. The
 * task's branch is brought home first when this Mac lacks the version.
 */
export async function leftHomeAt(
  copies: {
    localReviewBase?: WorkspaceService["localReviewBases"]["local"];
    homeRepo: (repoId: string | null) => Promise<string | undefined>;
    bringBranchHome: (taskId: string) => Promise<unknown>;
  },
  record: Pick<TaskRecord, "id" | "branch" | "repoId"> | undefined,
  headSha?: string,
): Promise<string | undefined> {
  const measured = copies.localReviewBase;
  if (!measured || !record?.branch) return undefined;
  const repoDir = await copies.homeRepo(record.repoId ?? null);
  if (!repoDir || !(await measured(repoDir, record.id, undefined))) return undefined;
  if (!headSha || !(await commitOf(repoDir, headSha))) await copies.bringBranchHome(record.id);
  const head = headSha ?? (await commitOf(repoDir, `refs/heads/${record.branch}`));
  const from = head && (await measured(repoDir, record.id, head));
  return from ? git(repoDir, ["merge-base", from, head]).catch(() => undefined) : undefined;
}
