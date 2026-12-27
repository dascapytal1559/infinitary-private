/**
 * A phone job GitHub dropped unstarted (FORK.md, "The phone lines"). GitHub ends a job that has
 * waited this long for a self-hosted runner, and ZM4's place rests while ZM4 is in use, so a job
 * can wait that long. When a phone run ends that way, fork-phone-dropped.yml reruns its failed
 * jobs, which puts the dropped ones back in line at the same version.
 *
 * It does not cap its own asks: GitHub stops rerunning a run 30 days after it started. It asks
 * nothing when a job failed for another reason, since that run needs reading, and a rerun would
 * run the failed job again too.
 */

/** GitHub's own limit on a self-hosted job's wait. */
const QUEUE_LIMIT_MS = 24 * 60 * 60 * 1000;

/** GitHub ends the job from a sweep of its own, whose time need not fall past the limit to the second. */
const SLACK_MS = 10 * 60 * 1000;

const PASSED = new Set(["success", "skipped"]);

const listed = (jobs) => jobs.map((job) => `- ${job.name} (job ${Number(job.id)})`).join("\n");

/** Whether GitHub ended `job`, asking for one of `pools`, after its whole wait without starting it. */
function dropped(job, pools) {
  return (
    job.status === "completed" &&
    !PASSED.has(job.conclusion) &&
    !job.runner_id &&
    !job.runner_name &&
    (job.steps ?? []).length === 0 &&
    job.labels.some((label) => pools.includes(label)) &&
    Date.parse(job.completed_at) - Date.parse(job.created_at) >= QUEUE_LIMIT_MS - SLACK_MS
  );
}

/** What to do with one attempt of a phone run that ended: `{ act: "rerun" | "none", words }`. */
async function judge({ github, owner, repo, runId, attempt, pools }) {
  const label = `Run ${Number(runId)}, attempt ${attempt}`;
  const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRunAttempt, {
    owner,
    repo,
    run_id: runId,
    attempt_number: attempt,
    per_page: 100,
  });
  const lost = jobs.filter((job) => dropped(job, pools));
  if (lost.length === 0) return { act: "none", words: `${label} holds no job GitHub dropped unstarted.` };
  const never = `GitHub dropped these jobs after their whole wait, unstarted:\n\n${listed(lost)}\n\n`;
  // A cancelled job beside a dropped one is one the drop's own failure stopped, and reruns with it.
  const failed = jobs.filter((job) => job.conclusion === "failure" && !lost.includes(job));
  if (failed.length > 0)
    return {
      act: "none",
      words: `${label}: ${never}These jobs failed, so nothing reruns and the request's author reads the run:\n\n${listed(failed)}`,
    };
  const { data: now } = await github.rest.actions.getWorkflowRun({ owner, repo, run_id: runId });
  if (now.run_attempt !== attempt || now.status !== "completed")
    return { act: "none", words: `${label}: ${never}The run has run again since, so nothing more reruns.` };
  return { act: "rerun", words: `${label}: ${never}This run asked GitHub to rerun its failed jobs.` };
}

/**
 * The workflow's step: judges the run that ended, or the run a person named for a dry run, and
 * reruns its failed jobs when the verdict says so. `act` is "rerun" only once GitHub took the ask.
 */
export async function rerunDropped({ github, context, core, pools, runId, attempt }) {
  const { owner, repo } = context.repo;
  const dry = Boolean(runId);
  const run = dry
    ? (await github.rest.actions.getWorkflowRun({ owner, repo, run_id: Number(runId) })).data
    : context.payload.workflow_run;
  const which = dry && attempt ? Number(attempt) : run.run_attempt;
  const verdict = await judge({ github, owner, repo, runId: run.id, attempt: which, pools });
  if (verdict.act === "rerun" && !dry) {
    await github.rest.actions.reRunWorkflowFailedJobs({ owner, repo, run_id: run.id });
    core.notice(verdict.words);
  }
  const words = dry ? `Dry run, which reruns nothing. ${verdict.words}` : verdict.words;
  await core.summary.addRaw(`${words}\n`).write();
  core.info(words);
  return { act: dry ? "none" : verdict.act, words };
}
