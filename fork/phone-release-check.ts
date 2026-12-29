/**
 * Pre-release iPhone simulator screen check gate for `fork/release-phone.sh`
 * (FORK.md, "The phone app").
 *
 * Before a TestFlight build archives and uploads, confirms that the target
 * commit already passed the iPhone simulator screen checks on GitHub: a passing
 * whole `phone.yml` request, a `phone-daily.yml` run that dealt every part and
 * passed them all, or a passing batch run's `Phone checks (iPhone)` jobs, each
 * at that exact commit. If none exists yet, dispatches
 * `phone.yml` with `device=iphone` on `origin`, waits for completion, and
 * exits non-zero on failure so the release stops before archiving or uploading.
 *
 *   node fork/phone-release-check.ts --commit <sha> [--repo <owner/name>]
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import type { Run } from "../scripts/phone-order.ts";
import { passedPhoneRun } from "../scripts/phone-release-passed.ts";

export type WorkflowRun = {
  id: number;
  head_sha: string;
  display_title?: string;
  status: string;
  conclusion: string | null;
};

export type WorkflowJob = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
};

/** Extracts `owner/repo` from an HTTPS or SSH GitHub remote URL. */
export function parseGitHubRepo(remoteUrl: string): string | undefined {
  const trimmed = remoteUrl.trim();
  const match = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i.exec(trimmed);
  return match?.[1];
}

// An affected request runs only the parts near a change, so neither its pass nor its run is a release's proof.
const isWholeRequest = (run: WorkflowRun, commit: string) =>
  run.head_sha === commit && run.display_title === "phone · whole request";

export function isPassingPhoneRun(run: WorkflowRun, commit: string): boolean {
  return isWholeRequest(run, commit) && run.status === "completed" && run.conclusion === "success";
}

/** True when a batch run for `commit` ran `Phone checks (iPhone)` jobs and every one passed. */
export function hasPassingBatchPhoneJobs(jobs: readonly WorkflowJob[]): boolean {
  const phoneJobs = jobs.filter((job) => job.name.includes("Phone checks (") && job.name.includes("iPhone"));
  return phoneJobs.length > 0 && phoneJobs.every((job) => job.status === "completed" && job.conclusion === "success");
}

function runGh(args: string[], cwd: string): string {
  return execFileSync("gh", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function ghJson<T>(path: string, cwd: string): T {
  const out = runGh(["api", path], cwd);
  return JSON.parse(out) as T;
}

export async function findPassingRun(
  repo: string,
  commit: string,
  read: <T>(path: string) => T,
): Promise<{ kind: string; id: number } | undefined> {
  const phoneRuns = read<{ workflow_runs: WorkflowRun[] }>(
    `repos/${repo}/actions/workflows/phone.yml/runs?head_sha=${commit}&status=completed&per_page=30`,
  ).workflow_runs;
  const passedPhone = phoneRuns.find((run) => isPassingPhoneRun(run, commit));
  if (passedPhone) return { kind: "phone.yml", id: passedPhone.id };

  // The daily run's conclusion is success on a day it skipped every phone part, so only its dealt jobs are read.
  const dailyRuns = read<{ workflow_runs: Run[] }>(
    `repos/${repo}/actions/workflows/phone-daily.yml/runs?head_sha=${commit}&per_page=30`,
  ).workflow_runs;
  const passedDaily = await passedPhoneRun(
    dailyRuns,
    async (run) =>
      read<{ jobs: WorkflowJob[] }>(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`).jobs,
    commit,
  );
  if (passedDaily) return { kind: "phone-daily.yml", id: passedDaily.id };

  const batchRuns = read<{ workflow_runs: WorkflowRun[] }>(
    `repos/${repo}/actions/workflows/batch-pull-request.yml/runs?head_sha=${commit}&status=completed&per_page=10`,
  ).workflow_runs;
  for (const batch of batchRuns) {
    if (batch.conclusion !== "success") continue;
    const jobs = read<{ jobs: WorkflowJob[] }>(
      `repos/${repo}/actions/runs/${batch.id}/jobs?per_page=100`,
    ).jobs;
    if (hasPassingBatchPhoneJobs(jobs)) return { kind: "batch-pull-request.yml", id: batch.id };
  }
  return undefined;
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      commit: { type: "string" },
      repo: { type: "string" },
      "repo-dir": { type: "string" },
    },
  });
  const cwd = values["repo-dir"] ? resolve(values["repo-dir"]) : process.cwd();
  const commit = values.commit?.trim();
  if (!commit || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error("usage: node fork/phone-release-check.ts --commit <40-hex-sha> [--repo <owner/name>]");
  }
  const repo =
    values.repo?.trim() ||
    process.env.PHONE_RELEASE_REPO?.trim() ||
    parseGitHubRepo(
      execFileSync("git", ["remote", "get-url", "origin"], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
  if (!repo) {
    throw new Error("could not determine GitHub owner/repo from origin remote; pass --repo <owner/name>");
  }

  const existing = await findPassingRun(repo, commit, (path) => ghJson(path, cwd));
  if (existing) {
    console.log(`iPhone simulator screen checks already passed on ${commit.slice(0, 12)} (${existing.kind} run ${existing.id}).`);
    return;
  }

  // Dispatch phone.yml with device=iphone on origin and wait for it to pass.
  const originMain = execFileSync("git", ["ls-remote", "origin", "refs/heads/main"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).split(/\s+/)[0];
  let refName = "main";
  let pushedTempBranch = false;
  if (originMain !== commit) {
    refName = `tmp/phone-release-${commit.slice(0, 12)}`;
    execFileSync("git", ["push", "--quiet", "origin", `${commit}:refs/heads/${refName}`], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    pushedTempBranch = true;
  }

  try {
    const wholeRequests = () =>
      ghJson<{ workflow_runs: WorkflowRun[] }>(
        `repos/${repo}/actions/workflows/phone.yml/runs?branch=${encodeURIComponent(refName)}&event=workflow_dispatch&per_page=100`,
        cwd,
      ).workflow_runs.filter((run) => isWholeRequest(run, commit));
    // GitHub lists a new run some seconds after its dispatch, so an earlier one must not be taken for it.
    const earlier = new Set(wholeRequests().map((run) => run.id));
    const startedAt = Date.now();
    console.log(`No passing iPhone simulator screen check on ${commit.slice(0, 12)}; dispatching phone.yml (device=iphone) on ${refName}...`);
    runGh(
      [
        "workflow",
        "run",
        "phone.yml",
        "--repo",
        repo,
        "--ref",
        refName,
        "-f",
        "device=iphone",
        "-f",
        "task=release-phone",
        "-f",
        `reason=iPhone simulator screen check before TestFlight release of ${commit.slice(0, 12)}`,
      ],
      cwd,
    );

    let runId: number | undefined;
    for (let attempt = 0; attempt < 15; attempt++) {
      const match = wholeRequests().find((run) => !earlier.has(run.id));
      if (match) {
        runId = match.id;
        break;
      }
      if (Date.now() - startedAt > 60_000) break;
      sleep(2000);
    }
    if (!runId) {
      throw new Error(`dispatched phone.yml for ${commit.slice(0, 12)} on ${refName}, but could not find the workflow run`);
    }
    console.log(`Watching phone.yml run ${runId}...`);
    execFileSync("gh", ["run", "watch", String(runId), "--repo", repo, "--exit-status"], {
      cwd,
      stdio: "inherit",
    });
    console.log(`iPhone simulator screen checks passed on ${commit.slice(0, 12)} (phone.yml run ${runId}).`);
  } finally {
    if (pushedTempBranch) {
      try {
        execFileSync("git", ["push", "--quiet", "origin", "--delete", refName], {
          cwd,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch {
        console.error(`warning: could not delete temporary branch ${refName} on origin`);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
