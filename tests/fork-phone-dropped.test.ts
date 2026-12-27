import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { githubScript, loadYamlFile, root, workflowValue } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

// The captain's ask with ZM4's resting phone place: GitHub drops a self-hosted job that waits 24
// hours, so fork-phone-dropped.yml asks for such a job again, counted, and no phone check is lost
// (FORK.md, "The phone lines"). These run the workflow's own script step.

type Job = {
  id: number;
  name: string;
  conclusion: string;
  created_at: string;
  completed_at: string;
  runner_id: number;
  steps: unknown[];
  labels: string[];
};
type Run = { id: number; run_attempt: number; status: string; conclusion: string };

// Run 51952454089 of phone.yml as GitHub recorded it, cut to its request job, one job that ran and
// two still in line when the run was cancelled about six hours in; each job's steps cut to at most one.
const recorded = JSON.parse(
  readFileSync(
    new URL("./fixtures/fork-phone-dropped/run-51952454089.json", import.meta.url),
    "utf8",
  ),
) as { run: Run; jobs: Job[] };

const [FIRST_WAITING, RAN] = [160629331206, 160629331244];

/**
 * The recorded run had its unstarted jobs waited `hours` from their creation before they ended.
 * No phone job has waited out GitHub's limit yet, so only the end time is moved.
 */
function waited(hours: number, change: (job: Job) => Partial<Job> = () => ({})): Job[] {
  return recorded.jobs.map((job) => {
    const moved =
      job.runner_id === 0
        ? {
            ...job,
            completed_at: new Date(Date.parse(job.created_at) + hours * 3_600_000).toISOString(),
          }
        : job;
    return { ...moved, ...change(moved) };
  });
}

type Step = { id?: string; if?: string; uses?: string; with?: Record<string, unknown> };
const workflow = loadYamlFile(".github/workflows/fork-phone-dropped.yml") as {
  jobs: { rerun: { if: string; steps: Step[] } };
};
const job = workflow.jobs.rerun;
const step = job.steps.find((one) => one.id === "judge");
const upload = job.steps.find((one) => one.uses?.startsWith("actions/upload-artifact@"));

/** The workflow's script step on one ended run, or by hand with its id, against GitHub in memory. */
async function run(jobs: Job[], { dry = false, now = recorded.run as Run } = {}) {
  const reruns: unknown[] = [];
  const outputs: Record<string, string> = {};
  const summary: string[] = [];
  const github = {
    rest: {
      actions: {
        listJobsForWorkflowRunAttempt: async () => ({ data: jobs }),
        getWorkflowRun: async () => ({ data: now }),
        reRunWorkflowFailedJobs: async (params: unknown) => {
          reruns.push(params);
        },
      },
    },
    paginate: async (list: () => Promise<{ data: unknown[] }>) => (await list()).data,
  };
  const core = {
    summary: {
      addRaw(text: string) {
        summary.push(text);
        return this;
      },
      write: async () => undefined,
    },
    notice: () => undefined,
    info: () => undefined,
    setOutput: (name: string, value: string) => {
      outputs[name] = value;
    },
  };
  const temp = scratchDir("phone-dropped-");
  mkdirSync(temp, { recursive: true });
  const env = {
    GITHUB_WORKSPACE: root,
    RUNNER_TEMP: temp,
    RUN: dry ? String(recorded.run.id) : "",
    ATTEMPT: "",
  };
  await githubScript(String(step?.with?.script), [
    "github",
    "context",
    "core",
    "process",
    "require",
  ])(
    github,
    { repo: { owner: "OWNER", repo: "NAME" }, payload: { workflow_run: recorded.run } },
    core,
    { env },
    createRequire(import.meta.url),
  );
  return {
    reruns,
    counted: workflowValue(upload?.if ?? "", { steps: { judge: { outputs } } }),
    summary: summary.join(""),
    record: readFileSync(join(temp, "phone-dropped-rerun.txt"), "utf8"),
  };
}

const RERUN = [{ owner: "OWNER", repo: "NAME", run_id: recorded.run.id }];

describe("a phone job GitHub dropped unstarted", () => {
  it("is asked for again after its whole wait, and counted", async () => {
    const jobs = waited(24, (one) => (one.id === FIRST_WAITING ? { conclusion: "failure" } : {}));
    const ran = await run(jobs);
    expect(ran.reruns).toEqual(RERUN);
    expect(ran.counted).toBe(true);
    expect(ran.record).toContain(`job ${FIRST_WAITING}`);
    expect(ran.record).not.toContain(`job ${RAN}`);
  });

  it("leaves a run cancelled before the wait was up, as GitHub recorded it", async () => {
    const ran = await run(recorded.jobs);
    expect(ran.reruns).toEqual([]);
    expect(ran.counted).toBe(false);
  });

  it("leaves a run beside a job that failed for its own reason", async () => {
    const ran = await run(waited(24, (one) => (one.id === RAN ? { conclusion: "failure" } : {})));
    expect(ran.reruns).toEqual([]);
    expect(ran.summary).toContain(`job ${RAN}`);
  });

  it("leaves a job that waited for one of GitHub's own machines", async () => {
    const ran = await run(waited(24, () => ({ labels: ["ubuntu-24.04"] })));
    expect(ran.reruns).toEqual([]);
  });

  it("leaves a run that has run again since", async () => {
    const now = { ...recorded.run, run_attempt: 2, status: "in_progress" };
    expect((await run(waited(24), { now })).reruns).toEqual([]);
  });

  it("reruns nothing when a person reads a run by hand", async () => {
    const ran = await run(waited(24), { dry: true });
    expect(ran.reruns).toEqual([]);
    expect(ran.counted).toBe(false);
    expect(ran.summary).toContain("Dry run");
  });

  it("starts on a phone run that did not pass, and by hand", () => {
    const starts = (event_name: string, conclusion: string) =>
      workflowValue(job.if, {
        github: { event_name, event: { workflow_run: { conclusion } } },
      });
    expect(starts("workflow_run", "failure")).toBe(true);
    expect(starts("workflow_run", "cancelled")).toBe(true);
    expect(starts("workflow_run", "success")).toBe(false);
    expect(starts("workflow_dispatch", "")).toBe(true);
  });
});
