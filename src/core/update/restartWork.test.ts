import { chmodSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { expect, it, vi } from "vitest";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { hostEnv } from "../hostEnv";
import { JobManager } from "../jobs/jobManager";
import { ProtectedSecrets } from "../secrets/protected";
import { SecretRequests } from "../secrets/requests";
import { JobEnds } from "../session/conversationRules";
import { homeRestartWork } from "./restartWork";

// The person's ask, a restart they command from afar, came with one bound:
// work that is unsafe to stop is never cut. What a restart would end is read
// from each kind of work's own owner, so a kind missing here would be cut.
const TASKS = new Map([
  ["t1", { title: "Fix the footer" }],
  ["t2", { title: "Plan the release" }],
  ["t3", { title: "Test on the other Mac", deviceId: "mac-2" }],
]);

function work(sources: Partial<Parameters<typeof homeRestartWork>[0]> = {}) {
  const jobs = new JobManager({ onExit: () => {} });
  const jobEnds = new JobEnds({
    store: { rows: () => [], keep: () => {}, forget: () => {}, markStopped: () => {} },
    tell: () => "kept",
    now: () => 7_000,
  });
  const read = homeRestartWork({
    crew: { wouldStopHere: () => [], cannotStopHere: () => [] },
    jobs,
    jobEnds,
    firstmate: { isBusy: () => false },
    secrets: { usesRunning: () => 0 },
    tasks: TASKS,
    moved: () => {},
    ...sources,
  });
  return { jobs, jobEnds, read };
}

it("names each background command and subagent here by its task, and none on another computer", async () => {
  const { jobs, jobEnds, read } = work();
  const started = await jobs.run({
    ownerId: "t1",
    command: "sleep 60",
    cwd: "/tmp",
    background: true,
  });
  if (started.kind !== "job") throw new Error("expected a job");
  jobEnds.clientNamed("t2", [{ id: "agent-1", description: "Read the changelog" }]);
  jobEnds.clientNamed("t3", [{ id: "agent-2", description: "Run the suite there" }]);

  expect(read.atRisk().map(({ kind, title }) => ({ kind, title }))).toEqual([
    { kind: "job", title: "Fix the footer" },
    { kind: "client", title: "Plan the release" },
  ]);
  jobs.disposeAll();
});

it("counts the first mate's turn, which a restart waits for", () => {
  const { read } = work({ firstmate: { isBusy: () => true } });
  expect(read.atRisk()).toEqual([
    expect.objectContaining({ kind: "first-mate", title: m.settingsHomeUpdateFirstMate() }),
  ]);
});

it("counts an approved use of a secret from its start until its program ends", async () => {
  const cwd = realpathSync(scratchDir("restart-secret-"));
  mkdirSync(join(cwd, "scripts"));
  const deploy = join(cwd, "scripts", "deploy");
  writeFileSync(deploy, "#!/bin/sh\ntouch began\nwhile [ ! -f go ]; do sleep 0.05; done\n");
  chmodSync(deploy, 0o755);
  const backend = await ProtectedSecrets.open({
    dir: scratchDir("secrets-owner-"),
    custody: disposableCustody(),
    authentication: { available: async () => true, confirm: async () => true },
    environment: () => hostEnv({}),
    initialize: true,
  });
  await backend.putSecret("staging-deploy", "Staging deploy token", Buffer.from("invented-token"), {
    discoverable: true,
  });
  const requests = new SecretRequests(backend);
  const { request } = await requests.inject({
    id: "deploy-staging",
    reason: "Deploy the reviewed staging build",
    env: { STAGING_DEPLOY_TOKEN: "staging-deploy" },
    argv: ["scripts/deploy"],
    cwd,
  });
  const pending = requests.pending(request);
  if (!pending) throw new Error("not waiting");
  const { read } = work({ secrets: { usesRunning: () => backend.running.count() } });
  expect(read.atRisk()).toEqual([]);

  const proof = await backend.confirmUse(request, pending.digest, pending.expires, "Run deploy");
  const over = requests.approve(request, proof);
  await vi.waitFor(() => expect(existsSync(join(cwd, "began"))).toBe(true), { timeout: 4_000 });
  expect(read.atRisk()).toEqual([
    expect.objectContaining({ kind: "secret", title: m.viewHomeRestartSecretUse() }),
  ]);

  writeFileSync(join(cwd, "go"), "");
  await over;
  await vi.waitFor(() => expect(read.atRisk()).toEqual([]), { timeout: 4_000 });
});
