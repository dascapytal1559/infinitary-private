import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  findPassingRun,
  hasPassingBatchPhoneJobs,
  isPassingPhoneRun,
  parseGitHubRepo,
  type WorkflowJob,
} from "../fork/phone-release-check";
import { AFFECTED_REQUEST_TITLE } from "../scripts/phone-last-pass";
import { WHOLE_REQUEST_TITLES } from "../scripts/phone-repeat-request";
import { PASSED, passedRun, pullRequest, rehearsal, workflow } from "./helpers/batchPullFixtures";
import { runJobNames } from "./helpers/ciJobNames";
import { loadYamlFile, workflowString, workflowValue } from "./helpers/releaseWorkflows";

const FORK_REPO = "a-fork/infinitary";
const UPSTREAM_REPO = "infinitary-labs/infinitary";

type Step = {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  env?: Record<string, string>;
};

const phoneWorkflow = loadYamlFile(".github/workflows/phone.yml") as {
  "run-name": string;
  on: { workflow_call: { inputs: Record<string, unknown> } };
  jobs: {
    request: { outputs: Record<string, string>; steps: Step[] };
    "native-phone": { strategy: { matrix: { include: string } }; steps: Step[] };
    "part-times": { if: string };
  };
};

function phoneRunName(repository: string, inputs: Record<string, unknown>): string {
  return workflowString(phoneWorkflow["run-name"], {
    github: { event_name: "workflow_dispatch", repository },
    inputs: { parts: "", device: "", evidence_run: "", waits: false, tools: false, ...inputs },
  });
}

// Intent: FORK.md, "iPhone-only batch and release phone checks" (Elon's pick on INF-1178).
describe("fork iPhone-only phone.yml rules", () => {
  it("keeps affected run-name for last_pass discovery when device is iphone on a fork", () => {
    expect(phoneRunName(FORK_REPO, { affected: true, device: "iphone" })).toBe(
      AFFECTED_REQUEST_TITLE,
    );
    expect(phoneRunName(FORK_REPO, { affected: true, device: "" })).toBe(AFFECTED_REQUEST_TITLE);
    // Upstream keeps its original rule: naming a single device is not an every-device affected pass.
    expect(phoneRunName(UPSTREAM_REPO, { affected: true, device: "iphone" })).toBe(
      WHOLE_REQUEST_TITLES.phone[1],
    );
    expect(phoneRunName(FORK_REPO, { affected: true, device: "ipad" })).toBe(
      WHOLE_REQUEST_TITLES.phone[1],
    );
  });

  it("refuses ipad and duo on a fork in the request validation step", () => {
    const validate = phoneWorkflow.jobs.request.steps.find((step) =>
      step.run?.includes("Unknown phone device"),
    )!;
    expect(validate.env?.FORK).toBeDefined();
    expect(workflowValue(validate.env!.FORK!, { github: { repository: FORK_REPO } })).toBe(true);
    expect(workflowValue(validate.env!.FORK!, { github: { repository: UPSTREAM_REPO } })).toBe(
      false,
    );
    expect(validate.run).toContain('"$FORK" = true');
    expect(validate.run).toContain('"$DEVICE" = ipad');
    expect(validate.run).toContain('"$DEVICE" = duo');
  });

  it("defaults empty device to iphone on a fork across request-select, release-select and matrix", () => {
    const requestSelect = phoneWorkflow.jobs.request.steps.find(
      (step) => step.id === "request-select",
    )!;
    const releaseSelect = phoneWorkflow.jobs.request.steps.find(
      (step) => step.id === "release-select",
    )!;
    const batchSelect = phoneWorkflow.jobs.request.steps.find(
      (step) => step.id === "batch-select",
    )!;

    expect(
      workflowString(requestSelect.env!.DEVICE!, {
        inputs: { device: "" },
        github: { repository: FORK_REPO },
      }),
    ).toBe("iphone");
    expect(
      workflowString(requestSelect.env!.DEVICE!, {
        inputs: { device: "" },
        github: { repository: UPSTREAM_REPO },
      }),
    ).toBe("");

    expect(
      workflowString(releaseSelect.env!.DEVICE!, {
        github: { repository: FORK_REPO },
      }),
    ).toBe("iphone");
    expect(
      workflowString(releaseSelect.env!.DEVICE!, {
        github: { repository: UPSTREAM_REPO },
      }),
    ).toBe("");

    expect(
      workflowString(batchSelect.env!.DEVICE!, {
        inputs: { device: "" },
        github: { repository: FORK_REPO },
      }),
    ).toBe("iphone");

    const gateStep = phoneWorkflow.jobs["native-phone"].steps.find((step) => step.id === "both")!;
    expect(workflowValue(gateStep.env!.FORK!, { github: { repository: FORK_REPO } })).toBe(true);
    expect(workflowValue(gateStep.env!.FORK!, { github: { repository: UPSTREAM_REPO } })).toBe(
      false,
    );
    expect(gateStep.run).toContain(
      'if [ "$FORK" = true ] && [ "$PHONE_DEVICE" = every ]; then PHONE_DEVICE=iphone; fi',
    );
  });
});

describe("fork batch-checks.yml iPhone screen check gate", () => {
  const batch = workflow("batch-checks.yml");

  it("runs iPhone phone checks on a fork batch touching phone inputs and skips on upstream", () => {
    const phoneJob = batch.jobs.phone!;
    expect(phoneJob.uses).toBe("./.github/workflows/phone.yml");
    expect(phoneJob.with).toMatchObject({
      device: "iphone",
      base: "${{ needs.batch.outputs.base }}",
      source_commit: "${{ inputs.head }}",
    });

    const forkNames = runJobNames("batch-pull-request.yml", {
      ...passedRun,
      github: { ...pullRequest(rehearsal.branch, FORK_REPO), repository: FORK_REPO },
      needs: {
        ...passedRun.needs,
        "phone-paths": { result: "success", outputs: { phone: "true" } },
        phone: { result: "success" },
      },
    });
    expect(forkNames.some((name) => name.includes(" · Read the phone paths"))).toBe(true);
    expect(forkNames.some((name) => name.includes(" · Phone checks (iPhone)"))).toBe(true);
    expect(forkNames).toContain(PASSED);

    const upstreamNames = runJobNames("batch-pull-request.yml", {
      ...passedRun,
      github: { ...pullRequest(rehearsal.branch, UPSTREAM_REPO), repository: UPSTREAM_REPO },
    });
    expect(upstreamNames.some((name) => name.includes(" · Read the phone paths"))).toBe(false);
    expect(upstreamNames.some((name) => name.includes(" · Phone checks (iPhone)"))).toBe(false);
  });

  it("stops the batch from passing when the iPhone phone check fails", () => {
    const failedPhoneNames = runJobNames("batch-pull-request.yml", {
      ...passedRun,
      github: { ...pullRequest(rehearsal.branch, FORK_REPO), repository: FORK_REPO },
      needs: {
        ...passedRun.needs,
        "phone-paths": { result: "success", outputs: { phone: "true" } },
        phone: { result: "failure" },
      },
    });
    expect(failedPhoneNames).not.toContain(PASSED);
  });

  it("skips phone checks when phone-paths finds no phone inputs", () => {
    const skippedNames = runJobNames("batch-pull-request.yml", {
      ...passedRun,
      github: { ...pullRequest(rehearsal.branch, FORK_REPO), repository: FORK_REPO },
      needs: {
        ...passedRun.needs,
        "phone-paths": { result: "success", outputs: { phone: "false" } },
        phone: { result: "skipped" },
      },
    });
    expect(skippedNames.some((name) => name.includes(" · Phone checks (iPhone)"))).toBe(false);
    expect(skippedNames).toContain(PASSED);
  });
});

describe("fork/phone-release-check helpers", () => {
  const sha = "a".repeat(40);

  it("parses HTTPS and SSH GitHub remote URLs", () => {
    expect(parseGitHubRepo("https://github.com/dascapytal1559/infinitary-private.git")).toBe(
      "dascapytal1559/infinitary-private",
    );
    expect(parseGitHubRepo("git@github.com:dascapytal1559/infinitary-private.git")).toBe(
      "dascapytal1559/infinitary-private",
    );
    expect(parseGitHubRepo("http://127.0.0.1:53266/forge/github.com/owner/repo.git")).toBe(
      "owner/repo",
    );
    expect(parseGitHubRepo("/local/path/repo")).toBeUndefined();
  });

  // The captain's TestFlight rule asks for a whole iPhone check, so a pass of the parts near a change is not one.
  it("accepts only passing whole phone.yml runs on the target commit", () => {
    expect(
      isPassingPhoneRun(
        {
          id: 1,
          head_sha: sha,
          display_title: "phone · whole request",
          status: "completed",
          conclusion: "success",
        },
        sha,
      ),
    ).toBe(true);
    expect(
      isPassingPhoneRun(
        {
          id: 2,
          head_sha: sha,
          display_title: "phone · affected request",
          status: "completed",
          conclusion: "success",
        },
        sha,
      ),
    ).toBe(false);
    expect(
      isPassingPhoneRun(
        {
          id: 3,
          head_sha: sha,
          display_title: "phone",
          status: "completed",
          conclusion: "success",
          event: "workflow_dispatch",
        },
        sha,
      ),
    ).toBe(false);
    expect(
      isPassingPhoneRun(
        {
          id: 4,
          head_sha: sha,
          display_title: "phone · whole request",
          status: "completed",
          conclusion: "failure",
        },
        sha,
      ),
    ).toBe(false);
  });

  // INF-1393's approved plan, piece 1: a whole passed deal of phone-daily.yml at the exact commit is a release's proof.
  // The run and its jobs are GitHub's own record of the fork's first daily run.
  describe("the daily phone run", () => {
    type DailyRun = { id: number; head_sha: string; conclusion: string | null };
    const daily = JSON.parse(readFileSync("tests/fixtures/phone-daily-run.json", "utf8")) as {
      run: DailyRun;
      jobs: WorkflowJob[];
    };
    const phone = (job: WorkflowJob) => job.name.includes("Phone checks (job ");
    /** What the gate finds at `commit` when GitHub holds only that run, with `jobs`. */
    const found = (jobs: WorkflowJob[], commit = daily.run.head_sha, run = daily.run) =>
      findPassingRun(FORK_REPO, commit, <T>(path: string) => {
        if (path.includes("/phone-daily.yml/runs")) return { workflow_runs: [run] } as T;
        return (path.includes(`/runs/${run.id}/jobs`) ? { jobs } : { workflow_runs: [] }) as T;
      });
    const pass = { kind: "phone-daily.yml", id: daily.run.id };

    it("proves the commit it dealt every iPhone part at", async () => {
      expect(daily.jobs.filter(phone)).toHaveLength(9);
      expect(await found(daily.jobs)).toEqual(pass);
      expect(await found(daily.jobs, sha)).toBeUndefined();
    });

    it("is read by its phone jobs, never by its own conclusion", async () => {
      const failed = { ...daily.run, conclusion: "failure" };
      expect(await found(daily.jobs, failed.head_sha, failed)).toEqual(pass);
      // A night its choosing step skips deals no phone job, and the run still ends in success.
      expect(daily.run.conclusion).toBe("success");
      expect(await found(daily.jobs.filter((job) => !phone(job)))).toBeUndefined();
    });

    it("is no proof with a part failed or missing", async () => {
      const last = daily.jobs.findLast(phone)!;
      const failing = daily.jobs.map((job) =>
        job === last ? { ...job, conclusion: "failure" } : job,
      );
      expect(await found(failing)).toBeUndefined();
      expect(await found(daily.jobs.filter((job) => job !== last))).toBeUndefined();
    });
  });

  it("requires every batch iPhone phone job to have passed", () => {
    expect(
      hasPassingBatchPhoneJobs([
        {
          id: 1,
          name: "Merge batch · Phone checks (iPhone) / Merge batch · Phone checks (job 1 of 2: iPhone)",
          status: "completed",
          conclusion: "success",
        },
        {
          id: 2,
          name: "Merge batch · Phone checks (iPhone) / Merge batch · Phone checks (job 2 of 2: iPhone)",
          status: "completed",
          conclusion: "success",
        },
      ]),
    ).toBe(true);
    expect(
      hasPassingBatchPhoneJobs([
        {
          id: 1,
          name: "Merge batch · Phone checks (iPhone) / Merge batch · Phone checks (job 1 of 2: iPhone)",
          status: "completed",
          conclusion: "success",
        },
        {
          id: 2,
          name: "Merge batch · Phone checks (iPhone) / Merge batch · Phone checks (job 2 of 2: iPhone)",
          status: "completed",
          conclusion: "failure",
        },
      ]),
    ).toBe(false);
    expect(hasPassingBatchPhoneJobs([])).toBe(false);
  });

  it("keeps fork/check-phone-branch.sh free of simulator boot commands", () => {
    const script = readFileSync("fork/check-phone-branch.sh", "utf8");
    expect(script).toContain("swift test");
    expect(script).toContain("xcodebuild build");
    expect(script).not.toContain("simctl boot");
  });
});
