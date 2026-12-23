import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "./helpers/scratchDirs";

// INF-763's approved plan, part phone-line-script: fork/phone-line.sh serves upstream's unchanged
// phone.yml from one Mac, one job at a time, each in a fresh capped virtual Mac. The script runs
// for real under bash with real curl and jq; GitHub's REST API is a local stand-in serving job
// records copied from real phone.yml runs, and tart, pmset and caffeinate are stand-ins on PATH.

vi.setConfig({ testTimeout: 10_000 });

const SCRIPT = resolve("fork/phone-line.sh");
const REPO = "owner/fork";
const TOKEN = "github_pat_11STANDIN0000000000000000";
const IMAGE = "infinitary-lane";

// `pmset -g ps` as ZM4 printed it on AC power, and the line it prints first on battery.
const ON_AC =
  "Now drawing from 'AC Power'\n -InternalBattery-0 (id=23199843)\t78%; AC attached; not charging present: true\n";
const ON_BATTERY =
  "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=23199843)\t78%; discharging; 4:37 remaining present: true\n";

type Job = {
  id: number;
  run_id: number;
  status: "queued" | "in_progress" | "completed";
  conclusion: string | null;
  name: string;
  labels: string[];
  runner_name: string | null;
};
type Reply = { status: number; json?: unknown } | { status: number; raw: string | Buffer };
type Runner = {
  id: number;
  name: string;
  status: string;
  busy: boolean;
  labels: { name: string }[];
  jit: string;
};

// Two jobs from real phone.yml runs (a queued request dealt into three jobs, and a small one), with
// the labels the fork's MAC_QUEUES names in place of upstream's mini-mac-phone and mini-mac-phone-small.
const phoneJob = (): Job => ({
  id: 158569337366,
  run_id: 51328229211,
  status: "queued",
  conclusion: null,
  name: "Manual request · Phone checks (job 1 of 3: iPhone)",
  labels: ["fork-phone"],
  runner_name: null,
});
const smallJob = (): Job => ({
  id: 158573949583,
  run_id: 51329566491,
  status: "queued",
  conclusion: null,
  name: "Manual request · Phone checks (job 1 of 1: iPhone)",
  labels: ["fork-phone-small"],
  runner_name: null,
});

const runnerTarball = gzipSync(Buffer.from("actions-runner stand-in\n"));

class GitHubStandIn {
  jobs: Job[] = [];
  runners = new Map<number, Runner>();
  calls: { method: string; path: string; body: string; auth: string | undefined }[] = [];
  /** The other line's runner takes the job before this line's runner starts. */
  otherLineTakes = false;
  private nextRunner = 41;
  private server: Server;
  url = "";

  constructor() {
    this.server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => this.answer(req, res, body));
    });
  }

  async start(): Promise<void> {
    await new Promise<void>((done) => this.server.listen(0, "127.0.0.1", done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): Promise<void> {
    return new Promise((done) => this.server.close(() => done()));
  }

  mints(): { name: string; labels: string[] }[] {
    return this.calls
      .filter((call) => call.path.endsWith("/actions/runners/generate-jitconfig"))
      .map((call) => JSON.parse(call.body));
  }

  private runOf(id: number): { id: number; status: string } {
    const jobs = this.jobs.filter((job) => job.run_id === id);
    const status = jobs.every((job) => job.status === "completed")
      ? "completed"
      : jobs.some((job) => job.status === "in_progress")
        ? "in_progress"
        : "queued";
    return { id, status };
  }

  private answer(req: IncomingMessage, res: ServerResponse, body: string): void {
    const url = new URL(req.url ?? "/", this.url);
    this.calls.push({
      method: req.method ?? "",
      path: url.pathname,
      body,
      auth: req.headers.authorization,
    });
    const reply = this.reply(req.method ?? "", url, body);
    if ("raw" in reply) {
      res.writeHead(reply.status);
      res.end(reply.raw);
    } else {
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(reply.json === undefined ? "" : JSON.stringify(reply.json));
    }
  }

  private reply(method: string, url: URL, body: string): Reply {
    const path = url.pathname;
    const repo = `/repos/${REPO}`;
    const runJobs = path.match(/\/actions\/runs\/(\d+)\/jobs$/);
    const oneJob = path.match(/\/actions\/jobs\/(\d+)$/);
    const oneRunner = path.match(/\/actions\/runners\/(\d+)$/);

    if (path === "/repos/actions/runner/releases/latest") {
      const name = "actions-runner-osx-arm64-2.339.1.tar.gz";
      return {
        status: 200,
        json: {
          tag_name: "v2.339.1",
          assets: [
            {
              name,
              digest: `sha256:${createHash("sha256").update(runnerTarball).digest("hex")}`,
              browser_download_url: `${this.url}/download/${name}`,
            },
          ],
        },
      };
    }
    if (path.startsWith("/download/")) return { status: 200, raw: runnerTarball };
    if (path === `${repo}/actions/workflows/phone.yml/runs`) {
      const wanted = url.searchParams.get("status");
      const runs = [...new Set(this.jobs.map((job) => job.run_id))]
        .map((id) => this.runOf(id))
        .filter((run) => !wanted || run.status === wanted);
      return { status: 200, json: { total_count: runs.length, workflow_runs: runs } };
    }
    if (runJobs) {
      const jobs = this.jobs.filter((job) => job.run_id === Number(runJobs[1]));
      return { status: 200, json: { total_count: jobs.length, jobs } };
    }
    if (oneJob) return { status: 200, json: this.jobs.find((job) => job.id === Number(oneJob[1])) };
    if (path === `${repo}/actions/runners/generate-jitconfig` && method === "POST") {
      const asked = JSON.parse(body) as { name: string; labels: string[] };
      const id = this.nextRunner++;
      const runner: Runner = {
        id,
        name: asked.name,
        status: "offline",
        busy: false,
        labels: asked.labels.map((name) => ({ name })),
        jit: `jit-config-for-${id}`,
      };
      this.runners.set(id, runner);
      const { jit, ...shown } = runner;
      return { status: 201, json: { runner: shown, encoded_jit_config: jit } };
    }
    if (path === `${repo}/actions/runners`) {
      const runners = [...this.runners.values()].map(({ jit: _jit, ...shown }) => shown);
      return { status: 200, json: { total_count: runners.length, runners } };
    }
    if (oneRunner) {
      const runner = this.runners.get(Number(oneRunner[1]));
      if (!runner) return { status: 404, json: { message: "Not Found" } };
      if (method === "DELETE") {
        if (runner.busy)
          return {
            status: 422,
            json: { message: "Bad request - Runner is currently running a job" },
          };
        this.runners.delete(runner.id);
        return { status: 204 };
      }
      const { jit: _jit, ...shown } = runner;
      return { status: 200, json: shown };
    }
    // The runner inside the virtual Mac, as the stand-in tart drives it.
    if (path === "/_standin/start" || path === "/_standin/finish") {
      const runner = [...this.runners.values()].find((one) => one.jit === body.trim());
      if (!runner) return { status: 401, raw: "unknown jit" };
      if (path === "/_standin/finish") {
        const job = this.jobs.find((one) => one.runner_name === runner.name);
        if (job) {
          job.status = "completed";
          job.conclusion = "success";
        }
        this.runners.delete(runner.id);
        return { status: 200, raw: "done" };
      }
      runner.status = "online";
      const label = runner.labels[0]?.name ?? "";
      const waiting = this.jobs.find(
        (job) => job.status === "queued" && job.labels.includes(label),
      );
      if (!waiting) return { status: 200, raw: "idle" };
      waiting.status = "in_progress";
      if (this.otherLineTakes) {
        waiting.runner_name = "phone-zm4-1766000000";
        return { status: 200, raw: "idle" };
      }
      waiting.runner_name = runner.name;
      runner.busy = true;
      return { status: 200, raw: "job" };
    }
    return { status: 404, json: { message: `stand-in has no ${method} ${path}` } };
  }
}

const TART_STANDIN = `#!/bin/bash
printf '%s\\n' "$*" >> "$TART_RECORD"
vms="$TART_STATE/vms"; stopped="$TART_STATE/stopped"
case "$1" in
  list) ls "$vms" ;;
  clone) [ -d "$vms/$2" ] && mkdir "$vms/$3" ;;
  set) [ -d "$vms/$2" ] ;;
  run) [ -d "$vms/$2" ] || exit 1
    while [ -d "$vms/$2" ] && ! [ -e "$stopped/$2" ]; do sleep 0.05; done ;;
  stop) touch "$stopped/$2" ;;
  delete) rm -rf "$vms/$2" "$stopped/$2" ;;
  exec)
    [ "$2" = -i ] || exit 0
    read -r jit
    answer="$(printf '%s' "$jit" | curl -s --data-binary @- "$STANDIN_URL/_standin/start")"
    if [ "$answer" != job ]; then
      while ! [ -e "$stopped/$3" ]; do sleep 0.05; done
      exit 143
    fi
    while [ -e "$TART_STATE/hold" ]; do
      if [ -e "$stopped/$3" ]; then echo "the job was cut off" >> "$TART_RECORD"; exit 143; fi
      sleep 0.05
    done
    echo "the job ended" >> "$TART_RECORD"
    printf '%s' "$jit" | curl -s --data-binary @- "$STANDIN_URL/_standin/finish" > /dev/null ;;
esac
`;

// Real curl, with each command line it was given kept for the check that no secret is on one.
const CURL_WATCH = `#!/bin/bash
printf '%s\\n' "$*" >> "$CURL_RECORD"
exec "$REAL_CURL" "$@"
`;

type Line = {
  dir: string;
  bin: string;
  tartRecord: string;
  curlRecord: string;
  tartState: string;
  tokenFile: string;
  pmset: string;
};

let github: GitHubStandIn;

afterEach(async () => {
  await github?.stop();
});

function realCurl(): string {
  for (const path of ["/usr/bin/curl", "/opt/homebrew/bin/curl", "/usr/local/bin/curl"]) {
    if (existsSync(path)) return path;
  }
  throw new Error("no curl to run the line with");
}

async function makeLine(options: { softnetAsRoot?: boolean } = {}): Promise<Line> {
  github = new GitHubStandIn();
  await github.start();
  const dir = scratchDir("phone-line-");
  const bin = join(dir, "bin");
  const tartState = join(dir, "tart");
  mkdirSync(bin);
  mkdirSync(join(tartState, "vms", IMAGE), { recursive: true });
  mkdirSync(join(tartState, "stopped"));
  writeFileSync(join(bin, "tart"), TART_STANDIN, { mode: 0o755 });
  writeFileSync(join(bin, "curl"), CURL_WATCH, { mode: 0o755 });
  writeFileSync(join(bin, "caffeinate"), "#!/bin/bash\nexit 0\n", { mode: 0o755 });
  const pmset = join(dir, "pmset-reading");
  writeFileSync(pmset, ON_AC);
  writeFileSync(join(bin, "pmset"), `#!/bin/bash\ncat "${pmset}"\n`, { mode: 0o755 });
  if (options.softnetAsRoot ?? true) {
    // Owned by root with the setuid bit, as the administrator step leaves softnet.
    symlinkSync("/usr/bin/sudo", join(bin, "softnet"));
  } else {
    // As Homebrew installs it: the account's own, no setuid bit.
    writeFileSync(join(bin, "softnet"), "#!/bin/bash\nexit 0\n", { mode: 0o755 });
  }
  const tokenFile = join(dir, "phone-line.token");
  writeFileSync(tokenFile, `${TOKEN}\n`, { mode: 0o600 });
  return {
    dir,
    bin,
    tartRecord: join(dir, "tart-record"),
    curlRecord: join(dir, "curl-record"),
    tartState,
    tokenFile,
    pmset,
  };
}

function runLine(
  line: Line,
  mode: string,
  which: "mini" | "zm4",
  extra: string[] = [],
): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((done, fail) => {
    const child = spawn(
      "/bin/bash",
      [SCRIPT, mode, "--line", which, "--repo", REPO, "--token-file", line.tokenFile, ...extra],
      {
        env: {
          PATH: `${line.bin}:/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin`,
          HOME: line.dir,
          TART_RECORD: line.tartRecord,
          TART_STATE: line.tartState,
          CURL_RECORD: line.curlRecord,
          REAL_CURL: realCurl(),
          STANDIN_URL: github.url,
          PHONE_LINE_API: github.url,
          PHONE_LINE_STATE: join(line.dir, "state"),
          PHONE_LINE_POLL_SECONDS: "0.2",
        },
      },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.on("error", fail);
    child.on("close", (code) => done({ code, out, err }));
  });
}

const tartCalls = (line: Line): string[] =>
  existsSync(line.tartRecord) ? readFileSync(line.tartRecord, "utf8").trim().split("\n") : [];
const clones = (line: Line): string[] =>
  readdirSync(join(line.tartState, "vms")).filter((name) => name !== IMAGE);

describe("fork/phone-line.sh", () => {
  // Approved plan: "A waiting phone_small job is taken before a phone job, as upstream's placement service does."
  it("takes a waiting small phone job before an older phone job", async () => {
    const line = await makeLine();
    github.jobs = [phoneJob(), smallJob()];

    const run = await runLine(line, "once", "mini");

    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    expect(github.mints().map((mint) => mint.labels)).toEqual([["fork-phone-small"]]);
    expect(github.jobs.map((job) => [job.id, job.status])).toEqual([
      [158569337366, "queued"],
      [158573949583, "completed"],
    ]);
    expect(run.out).toMatch(
      /mini took job 158573949583 "Manual request · Phone checks \(job 1 of 1: iPhone\)" of run 51329566491 from fork-phone-small/,
    );
  });

  // The captain's pick: "A fresh virtual Mac per job, as upstream runs it"; the Mac mini's line is 4 processors and 8 GiB.
  it("runs the Mac mini's job in a fresh clone of 4 processors and 8 GiB on softnet, then deletes it", async () => {
    const line = await makeLine();
    github.jobs = [phoneJob()];

    const run = await runLine(line, "once", "mini");

    expect(run.code).toBe(0);
    const [mint] = github.mints();
    const clone = `phone-line-mini-${mint?.name.replace("phone-mini-", "")}`;
    const calls = tartCalls(line);
    expect(calls).toContain(`clone ${IMAGE} ${clone}`);
    expect(calls).toContain(`set ${clone} --cpu 4 --memory 8192`);
    expect(calls.find((call) => call.startsWith(`run ${clone} `))).toMatch(
      / --dir=in:.*:ro --net-softnet$/,
    );
    expect(calls.indexOf("the job ended")).toBeLessThan(calls.indexOf(`delete ${clone}`));
    expect(clones(line)).toEqual([]);
    expect(run.out).toMatch(/mini job 158569337366 ended success after 0 minutes/);
    // The token reaches GitHub's API and not the runner's download, and neither it nor the runner's credential is
    // on a command line.
    const api = github.calls.filter(
      (call) => !call.path.startsWith("/_standin") && !call.path.startsWith("/download/"),
    );
    expect(new Set(api.map((call) => call.auth))).toEqual(new Set([`Bearer ${TOKEN}`]));
    expect(github.calls.find((call) => call.path.startsWith("/download/"))?.auth).toBeUndefined();
    const commandLines = `${readFileSync(line.tartRecord, "utf8")}${readFileSync(line.curlRecord, "utf8")}`;
    expect(commandLines).not.toContain(TOKEN);
    expect(commandLines).not.toContain("jit-config-for-");
  });

  // The goal: "On ZM4 it mints only while pmset reads AC Power".
  it("declines every waiting job on ZM4 while it runs on battery, saying why", async () => {
    const line = await makeLine();
    github.jobs = [phoneJob(), smallJob()];
    writeFileSync(line.pmset, ON_BATTERY);

    const run = await runLine(line, "once", "zm4");

    expect(run.code).toBe(0);
    expect(github.mints()).toEqual([]);
    expect(tartCalls(line).filter((call) => call.startsWith("clone"))).toEqual([]);
    expect(run.out).toMatch(
      /zm4 declined job 158573949583 "[^"]+" of run 51329566491: on battery power/,
    );
    expect(run.out).toMatch(
      /zm4 declined job 158569337366 "[^"]+" of run 51328229211: on battery power/,
    );
  });

  // The goal: ZM4's line runs at 6 processors and 16 GiB, and "never stops a running job".
  it("lets ZM4's running job finish when it is unplugged, and takes no other", async () => {
    const line = await makeLine();
    github.jobs = [
      phoneJob(),
      {
        ...phoneJob(),
        id: 158569337367,
        name: "Manual request · Phone checks (job 2 of 3: iPhone)",
      },
    ];
    writeFileSync(join(line.tartState, "hold"), "");

    const first = runLine(line, "once", "zm4");
    await vi.waitFor(() => expect(github.jobs[0]?.status).toBe("in_progress"), {
      interval: 50,
      timeout: 4000,
    });
    writeFileSync(line.pmset, ON_BATTERY);
    // The job keeps running while the line reads its runner twice more on battery.
    const unplugged = github.calls.length;
    const runnerReads = () =>
      github.calls.slice(unplugged).filter((call) => /\/actions\/runners\/\d+$/.test(call.path))
        .length;
    await vi.waitFor(() => expect(runnerReads()).toBeGreaterThanOrEqual(2), {
      interval: 50,
      timeout: 4000,
    });
    rmSync(join(line.tartState, "hold"));
    const took = await first;
    const next = await runLine(line, "once", "zm4");

    expect(took.code).toBe(0);
    const calls = tartCalls(line);
    expect(calls.find((call) => call.startsWith("set "))).toMatch(/ --cpu 6 --memory 16384$/);
    expect(calls).toContain("the job ended");
    expect(calls).not.toContain("the job was cut off");
    expect(calls.indexOf("the job ended")).toBeLessThan(
      calls.findIndex((call) => call.startsWith("stop ")),
    );
    expect(github.jobs.map((job) => job.status)).toEqual(["completed", "queued"]);
    expect(next.out).toMatch(
      /zm4 declined job 158569337367 "[^"]+" of run 51328229211: on battery power/,
    );
    expect(github.mints()).toHaveLength(1);
  });

  // Approved plan: "tart run --net-softnet ... once softnet is set up by the administrator step. Until then only the
  // builder's own test requests run."
  it("takes no job while softnet is not set up as root, and keeps shared networking to one test run", async () => {
    const line = await makeLine({ softnetAsRoot: false });
    github.jobs = [phoneJob()];

    const run = await runLine(line, "once", "mini");
    const serve = await runLine(line, "serve", "mini", ["--unisolated-network"]);

    expect(run.code).toBe(0);
    expect(run.out).toMatch(
      /mini declined job 158569337366 "[^"]+" of run 51328229211: softnet is not set up as root/,
    );
    expect(serve.code).toBe(2);
    expect(serve.err).toMatch(/--unisolated-network runs one test request only/);
    expect(github.mints()).toEqual([]);
  });

  // The goal: it "reads its token from a file only the account reads".
  it("refuses a token file other accounts can read, before it calls GitHub", async () => {
    const line = await makeLine();
    github.jobs = [phoneJob()];
    chmodSync(line.tokenFile, 0o644);

    const run = await runLine(line, "once", "mini");

    expect(run.code).toBe(2);
    expect(run.err).toMatch(/Other accounts can read .*phone-line\.token/);
    expect(github.calls).toEqual([]);
  });

  // The goal: one job per line, and the clone deleted; a runner the other line beat to its job would hold the
  // virtual Mac with no job to end it.
  it("removes its runner and clone when the other line takes the job first", async () => {
    const line = await makeLine();
    github.jobs = [phoneJob()];
    github.otherLineTakes = true;

    const run = await runLine(line, "once", "mini");

    expect(run.code).toBe(0);
    expect(github.runners.size).toBe(0);
    expect(github.calls.filter((call) => call.method === "DELETE")).toHaveLength(1);
    expect(clones(line)).toEqual([]);
    expect(run.out).toMatch(
      /mini removed runner phone-mini-\d+ and phone-line-mini-\d+: another runner took the job/,
    );
  });
});
