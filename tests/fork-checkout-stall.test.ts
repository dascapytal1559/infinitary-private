import { execFile, execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request as ask, createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { delimiter, join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanGitEnv, startGitHttpHost } from "./helpers/gitHttpHost";
import { BRANCH_CHECKOUT } from "./helpers/prCheckJobs";
import { loadCi, loadYamlFile, type WorkflowStep } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The ask: one stalled download while the branch check checks out a branch no
 * longer fails its job; the step gives up on the stall early and tries again
 * within its 10 minutes (docs/testing/checkout-time-limit.md). In run
 * 52508542455 the fetch took 4 seconds and the file download after it then
 * said nothing until the step's limit; four other checkouts stalled in the
 * fetch. The same then went to the two other checkouts whose fetch was counted
 * stalling: the phone request's (run 52461865804 failed on it) and the Linux
 * journeys'. Those two then left file contents out of the fetch, as the branch
 * check's does, so their time stays flat as main grows; later steps hold no
 * sign-in, or read with the one their step holds.
 */
vi.setConfig({ testTimeout: 20_000 });

const step = loadCi().jobs["code-checks"]?.steps.find(({ name }) => name === BRANCH_CHECKOUT) as {
  run: string;
  "timeout-minutes": number;
};
const TOKEN = "token-of-this-run";
const SIGN_IN = `basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}`;

/**
 * A pushed branch on a host that wants the run's token, and the step run
 * against it. Each git download opens with one request for the host's refs;
 * `stalls` says, in order, which of those the host never answers.
 */
async function pushedBranch(stalls: boolean[], script = step.run) {
  const dir = scratchDir("infinitary-checkout-stall-");
  const env = {
    ...cleanGitEnv(),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@localhost",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@localhost",
  };
  const origin = join(dir, "owner", "project");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  const work = join(dir, "work");
  mkdirSync(work);
  mkdirSync(origin, { recursive: true });
  git(origin, "init", "-q", "--bare", "-b", "main");
  // GitHub serves a fetch without file contents, and any commit or file by its id.
  git(origin, "config", "uploadpack.allowFilter", "true");
  git(origin, "config", "uploadpack.allowAnySHA1InWant", "true");
  git(work, "init", "-q", "-b", "main");
  // A version of the file no comparison reads, then the one the branch left.
  writeFileSync(join(work, "main.txt"), "first\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "feat: first");
  writeFileSync(join(work, "main.txt"), "main\n");
  git(work, "commit", "-q", "-am", "feat: main");
  git(work, "checkout", "-q", "-b", "inf/pushed");
  writeFileSync(join(work, "pushed.txt"), "pushed\n");
  writeFileSync(join(work, "main.txt"), "changed\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "feat: pushed");
  git(work, "push", "-q", origin, "--all");

  const host = await startGitHttpHost(
    (authorization) => authorization?.toLowerCase() === SIGN_IN.toLowerCase(),
  );
  host.setRoot(dir);
  let downloads = 0;
  const front: Server = createServer((req, res) => {
    if (req.url?.includes("/info/refs") && stalls[downloads++]) return;
    req.pipe(
      ask(host.origin + req.url, { method: req.method, headers: req.headers }, (reply) => {
        res.writeHead(reply.statusCode ?? 500, reply.headers);
        reply.pipe(res);
      }),
    );
  });
  await new Promise<void>((resolve) => front.listen(0, "127.0.0.1", resolve));
  onTestFinished(async () => {
    front.closeAllConnections();
    await new Promise((resolve) => front.close(resolve));
    await host.close();
  });

  const checked = join(dir, "checked");
  mkdirSync(checked);
  const run = (extra: Record<string, string>, step = script) =>
    new Promise<{ status: number; log: string }>((resolve) => {
      const child = execFile(
        "bash",
        // A runner's own command for a step that names no shell.
        ["-e", "-c", step],
        {
          cwd: checked,
          env: {
            ...env,
            TOKEN,
            GITHUB_SERVER_URL: `http://127.0.0.1:${(front.address() as AddressInfo).port}`,
            GITHUB_REPOSITORY: "owner/project",
            GITHUB_SHA: git(work, "rev-parse", "HEAD"),
            GITHUB_REF_NAME: "inf/pushed",
            GITHUB_WORKSPACE: checked,
            ...extra,
          },
        },
        (_error, stdout, stderr) =>
          resolve({ status: child.exitCode ?? -1, log: `${stdout}${stderr}` }),
      );
    });
  /** A file's version the checkout holds, read with no way to download one. */
  const held = (version: string) =>
    execFileSync("git", ["cat-file", "blob", version], {
      cwd: checked,
      env: { ...env, GIT_NO_LAZY_FETCH: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  const version = (name: string) => git(work, "rev-parse", name);
  return { dir, checked, git, run, held, version, downloads: () => downloads };
}

/** A folder for the front of PATH, holding the given scripts under their names. */
function standIns(dir: string, scripts: Record<string, string>) {
  const bin = join(dir, "bin");
  mkdirSync(bin);
  for (const [name, script] of Object.entries(scripts)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}`);
    chmodSync(join(bin, name), 0o755);
  }
  return `${bin}${delimiter}${process.env.PATH}`;
}

const SHORT = { CHECKOUT_TRY_SECONDS: "3", CHECKOUT_PAUSE_SECONDS: "0" };

describe("a stalled download in the branch check's checkout (ci.yml)", () => {
  for (const { stalled, stalls } of [
    { stalled: "the history", stalls: [true] },
    { stalled: "the pushed commit's files", stalls: [false, true] },
  ])
    it(`gives up on ${stalled} and downloads it on the next try`, async () => {
      const { checked, git, run, downloads } = await pushedBranch(stalls);
      const { status, log } = await run(SHORT);
      expect(status, log).toBe(0);
      // A checkout that never stalls asks twice; a busy machine may need another try.
      expect(downloads()).toBeGreaterThanOrEqual(3);
      expect(readFileSync(join(checked, "pushed.txt"), "utf8")).toBe("pushed\n");
      expect(git(checked, "status", "--porcelain", "--branch")).toBe("## inf/pushed");
    });

  it("fails after a third stall, with every try inside the step's own limit", async () => {
    const { dir, run } = await pushedBranch([]);
    // The clock alone is stood in for: `timeout` notes its limit and lets only
    // the third try, the fetch's last, reach git; `sleep` notes its pause.
    const spent = join(dir, "spent");
    const PATH = standIns(dir, {
      timeout: `echo "$1" >> '${spent}'\nshift\n[ "$(grep -c . '${spent}')" = 5 ] && exec "$@"\nexit 124\n`,
      sleep: `echo "$1" >> '${spent}'\n`,
    });
    const { status, log } = await run({ PATH });
    expect(status, log).toBe(1);
    const seconds = readFileSync(spent, "utf8").trim().split("\n").map(Number);
    // Three tries of each download, and a pause after the first two of each.
    expect(seconds).toHaveLength(10);
    expect(seconds.reduce((sum, each) => sum + each, 0)).toBeLessThan(step["timeout-minutes"] * 60);
  });
});

type HistoryCheckout = { file: string; job: string; name: string; env: Record<string, string> };

const PHONE_CHECKOUT: HistoryCheckout = {
  file: "phone.yml",
  job: "request",
  name: "Check out the request with main, the batches and the practice versions",
  env: { BASE_REF: "" },
};

const HISTORY_CHECKOUTS: HistoryCheckout[] = [
  PHONE_CHECKOUT,
  {
    file: "source-journeys.yml",
    job: "source-desktop",
    name: "Check out the source with main, the batches and the comparison base",
    env: { SOURCE_REF: "refs/heads/inf/pushed", BASE_REF: "origin/main", CHECKOUT_PATH: "." },
  },
];

function jobStep(file: string, job: string, name: string) {
  const workflow = loadYamlFile(`.github/workflows/${file}`) as {
    jobs: Record<string, { steps: WorkflowStep[] }>;
  };
  return workflow.jobs[job]?.steps.find((each) => each.name === name) as {
    run: string;
    "timeout-minutes": number;
  };
}

describe("a checkout of the whole history", () => {
  for (const { file, job, name, env } of HISTORY_CHECKOUTS) {
    for (const { stalled, stalls } of [
      { stalled: "the history", stalls: [true] },
      { stalled: "the version's files", stalls: [false, true] },
      { stalled: "the older files", stalls: [false, false, true] },
    ])
      it(`${file} gives up on ${stalled} with time left for a whole try`, async () => {
        const checkout = jobStep(file, job, name);
        const { dir, checked, run, held, version, downloads } = await pushedBranch(
          stalls,
          checkout.run,
        );
        const spent = join(dir, "spent");
        // The clock alone is stood in for: each notes the seconds it was given,
        // and `timeout` then ends the real git after 3.
        const PATH = standIns(dir, {
          timeout: `echo "$1" >> '${spent}'\nshift\nPATH="\${PATH#*:}" exec timeout 3 "$@"\n`,
          sleep: `echo "$1" >> '${spent}'\n`,
        });
        const { status, log } = await run({ ...env, PATH });
        expect(status, log).toBe(0);
        expect(downloads()).toBeGreaterThanOrEqual(4);
        expect(readFileSync(join(checked, "pushed.txt"), "utf8")).toBe("pushed\n");
        // The file as main had it, which a later step compares with, is here
        // without a sign-in; the version no comparison reads never came.
        expect(held(version("main:main.txt"))).toBe("main\n");
        expect(() => held(version("main~1:main.txt"))).toThrow();
        // Every try and pause of the run, the stalled one among them.
        const seconds = readFileSync(spent, "utf8").trim().split("\n").map(Number);
        expect(seconds.reduce((sum, each) => sum + each, 0)).toBeLessThan(
          checkout["timeout-minutes"] * 60,
        );
      });
  }

  it("phone.yml's chooser downloads an older file as it reads it, signed", async () => {
    const { file, job, name, env } = PHONE_CHECKOUT;
    const checkout = jobStep(file, job, name);
    const chooser = jobStep(file, job, "Choose affected parts for a crewmate request");
    const { dir, run, version } = await pushedBranch([], checkout.run);
    expect((await run(env)).status).toBe(0);
    // The chooser's program is stood in for by one read of a file's version
    // the checkout left out, as its reads at another version than main's are.
    const PATH = standIns(dir, { node: `git cat-file blob ${version("main~1:main.txt")}\n` });
    const chosen = join(dir, "chosen");
    const { status, log } = await run(
      { PATH, GITHUB_OUTPUT: chosen, BATCH_RUNS_TOKEN: TOKEN },
      chooser.run,
    );
    expect(status, log).toBe(0);
    expect(readFileSync(chosen, "utf8")).toBe("first\n");
  });
});
