/**
 * Intent: INF-8's crewmate found its merge card naming 301,265 added lines and
 * a settings change for a change of 2,080 lines that touched no settings file.
 * A local-only change merges into the project's local branch, so its merge card,
 * its review and the question whether a standing direction covers its merge
 * measure it from there, not from origin's older copy.
 * The project is a folder whose origin stands behind it, as a fork kept on one
 * computer does, read through the home's own workspace wiring.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { MergeReview } from "@shared/mergeReview";
import type { RepoDelivery } from "@shared/repos";
import { expect, it, vi } from "vitest";
import { gitRepo } from "../../../tests/helpers/crewHarnessGit";
import { readingsNone } from "../../../tests/helpers/mergeReadings";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import { homeCopiesOf } from "../computers/computers";
import { nativeServing } from "../decisions/decisionModel";
import { homeProjectWorkspace } from "../homeProjectGit";
import { appPathsFor } from "../paths";
import { CardStore } from "../storage/cardStore";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { APP_GIT_IDENTITY } from "../workspace/git";
import { RepoRegistry } from "../workspace/repoRegistry";
import type { CrewSupervisorOptions } from "./crewSupervisorOptions";
import { MergeDirections } from "./mergeDirections";
import { Reviews, type ReviewsHost } from "./reviews";
import { SettleFacts } from "./settleCardFacts";

// Real git, not about the utility-QoS clamp (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);
vi.setConfig({ testTimeout: 10_000 });

const BRANCH = "inf/crew-work-titles";

/** The project at its first commit, on main, with origin's copy of main beside it. */
function project() {
  const { dir } = gitRepo("infinitary-fork");
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, ...APP_GIT_IDENTITY, ...args], { encoding: "utf8" }).trim();
  const commit = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
    git("add", "--all");
    git("commit", "-q", "-m", `feat: add ${file}`);
  };
  /** Two commits another task merged: a settings file and a month of readings. */
  const othersWork = () => {
    commit(".infinitary/settings.json", '{ "rigor": "reviewed" }\n');
    commit("readings.csv", "day,total\n1,47\n2,51\n");
  };
  const originAt = (branch: string, ref: string) =>
    git("update-ref", `refs/remotes/origin/${branch}`, ref);
  /** The task's own two lines, on a branch from where `from` stands. */
  const taskWork = (from: string) => {
    git("switch", "-q", "-c", BRANCH, from);
    commit("titles.ts", 'export const title = "Work titles";\nexport const lines = 2;\n');
    git("switch", "-q", "main");
  };
  return { dir, git, commit, othersWork, originAt, taskWork };
}

/** The task at its finished version, read through the home's own workspace wiring. */
async function home(dir: string, delivery: RepoDelivery, workingBranch?: string) {
  const db = openInMemoryDatabase();
  const paths = appPathsFor(scratchDir("infinitary-local-review-base-"));
  const tasks = new TaskService({ db, strict: true, now: () => 1 });
  const repos = new RepoRegistry(db, paths.fleetDir);
  const { repo } = await repos.setup({ kind: "adopt", path: dir, name: "infinitary-fork" });
  repos.configure(repo.id, { delivery, ...(workingBranch ? { workingBranch } : {}) });
  seedTask(tasks, {
    id: "titles",
    title: "Build short work titles",
    status: "completed",
    repoId: repo.id,
    repoDir: dir,
    branch: BRANCH,
  });
  const options = {
    tasks,
    repos,
    paths,
    cardStore: new CardStore(db),
    workspace: homeProjectWorkspace(
      paths,
      () => [],
      () => tasks,
      () => repos,
    ),
  } as unknown as CrewSupervisorOptions;
  return { db, tasks, options };
}

/** The files the question whether a standing direction covers the merge was asked about. */
async function filesAsked(
  { db, tasks, options }: Awaited<ReturnType<typeof home>>,
  head: string,
  pull?: MergeReview,
) {
  seedDelivery(tasks, "titles", { headSha: head, ...(pull ? { mergeReviews: [pull] } : {}) });
  const asked: string[][] = [];
  const directions = new MergeDirections(
    { ...options, copiesOf: () => homeCopiesOf(tasks, options.workspace) },
    {
      ledger: new DecisionStore(db),
      words: () => "Build short work titles.",
      directions: () => [
        {
          id: "d-titles",
          text: "Merge a change that touches only titles.ts without asking me.",
          revision: 1,
          origin: "captain-turn",
          heard: { from: "turn" },
          scope: "infinitary-fork",
        },
      ],
      models: {
        allowsUse: () => true,
        switchMark: () => 0,
        decide: async (_caller, state, questions) => {
          const none = readingsNone(questions);
          if (none) return none;
          const files: { path: string }[] = JSON.parse(String(state.facts.changed_files));
          asked.push(files.map((file) => file.path));
          return nativeServing(questions, "titles-model").fail("provider").answers;
        },
      },
    },
  );
  const record = tasks.get("titles");
  if (!record) throw new Error("The seeded task is gone.");
  await directions.offer(record, pull?.id, {
    title: "Build short work titles",
    body: "<p>Each piece of work has a short title.</p>",
  });
  return asked;
}

/** What the merge card's strip, the review and the merge question say of the task's change. */
async function readings(dir: string, delivery: RepoDelivery, workingBranch?: string) {
  const crew = await home(dir, delivery, workingBranch);
  const { tasks, options } = crew;
  const facts = new SettleFacts(options, {
    now: () => 1,
    taskDelivery: () => delivery,
    reviewOpen: () => false,
  });
  facts.strip("titles");
  await vi.waitFor(() => expect(tasks.get("titles")?.delivery?.changeLines).toBeDefined());
  const strip = facts.strip("titles") ?? "";
  const builder = tasks.get("titles");
  if (!builder) throw new Error("The seeded task is gone.");
  const review = await new Reviews(options, {} as ReviewsHost).reviewFacts(builder);
  return {
    lines: strip.match(/data-fact="lines" title="([^"]*)"/)?.[1],
    settingsNotice: strip.includes("data-project-files"),
    reviewed: review.changedFiles,
    reviewLines: review.changeLines,
    base: review.base,
    asked: await filesAsked(crew, review.headSha),
  };
}

const OWN = {
  lines: "+2 added · −0 deleted",
  settingsNotice: false,
  reviewed: ["titles.ts"],
  reviewLines: { added: 2, deleted: 0 },
  asked: [["titles.ts"]],
};

it("counts a local-only change from the local main it merges into while origin's is behind", async () => {
  const { dir, othersWork, originAt, taskWork } = project();
  originAt("main", "main");
  othersWork();
  taskWork("main");
  expect(await readings(dir, "local-only")).toEqual({ ...OWN, base: "refs/heads/main" });
});

it("counts a local-only change from the project's local working branch when one is set", async () => {
  const { dir, git, othersWork, originAt, taskWork } = project();
  git("switch", "-q", "-c", "staging");
  originAt("staging", "staging");
  othersWork();
  taskWork("staging");
  expect(await readings(dir, "local-only", "staging")).toEqual({
    ...OWN,
    base: "refs/heads/staging",
  });
});

// A task starts from origin's copy while the local branch lacks its commits (`dispatchBase`):
// those commits are the project's, never the change's.
it("leaves out commits the change started from that only origin's main holds", async () => {
  const { dir, git, commit, othersWork, originAt, taskWork } = project();
  const start = git("rev-parse", "main");
  othersWork();
  originAt("main", "main");
  taskWork("refs/remotes/origin/main");
  git("reset", "-q", "--hard", start);
  // Another task merged here since, so the two copies of main went separate ways.
  commit("panel.ts", "export const panel = 1;\n");
  expect(await readings(dir, "local-only")).toEqual({
    ...OWN,
    base: "refs/remotes/origin/main",
  });
});

it("still counts a pull request's change from origin's main, which it merges into", async () => {
  const { dir, othersWork, originAt, taskWork } = project();
  originAt("main", "main");
  othersWork();
  taskWork("main");
  expect(await readings(dir, "direct-pr")).toMatchObject({
    lines: "+6 added · −0 deleted",
    settingsNotice: true,
    reviewed: [".infinitary/settings.json", "readings.csv", "titles.ts"],
    asked: [[".infinitary/settings.json", "readings.csv", "titles.ts"]],
  });
});

// A local-only task can offer a pull request by number; that one merges into origin's main.
it("asks about a named pull request's files from the branch it merges into, not the local one", async () => {
  const { dir, git, othersWork, originAt, taskWork } = project();
  originAt("main", "main");
  othersWork();
  taskWork("main");
  const head = git("rev-parse", BRANCH);
  const pull: MergeReview = {
    id: "titles-pull",
    kind: "github",
    host: "github.com",
    owner: "octo",
    name: "infinitary-fork",
    number: 57,
    headSha: head,
    branch: BRANCH,
    base: "main",
    method: "squash",
    title: "Build short work titles",
    at: 1,
  };
  expect(await filesAsked(await home(dir, "local-only"), head, pull)).toEqual([
    [".infinitary/settings.json", "readings.csv", "titles.ts"],
  ]);
});
