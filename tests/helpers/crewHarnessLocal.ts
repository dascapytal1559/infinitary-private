import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ChangeDelivery, createChangeDelivery } from "@core/orchestrator/changeDelivery";
import { ChangePresentations } from "@core/orchestrator/changePresentations";
import type { CrewmateSpec } from "@core/orchestrator/crewSession";
import { stageChangePresentation } from "@core/pi/changePresentation";
import { vi } from "vitest";
import { fakeCrewmate, intentOf, METER_RISK, setup, tick } from "./crewHarness";
import { gitRepo } from "./crewHarnessGit";
import { scratchDir } from "./scratchDirs";

export const LOCAL_TITLE = "The meter reads true";

/**
 * A task of a project that merges locally, started on its own branch in a
 * real working copy, with the crewmate's own tools over real git: the change
 * delivery is wired as homeCrew.ts and homeChangeDelivery.ts wire it, and
 * every ask for a forge is kept and refused, since such work reads none. A
 * test file that uses it unclamps the utility QoS and fakes the crew's timers
 * itself, as both are set per file.
 */
export async function localTask(
  where: {
    /** The care the project and the task run at; quick when absent. */
    rigor?: "quick" | "reviewed";
    /** The clone's `origin`, which a project that merges locally may still have. */
    origin?: string;
  } = {},
) {
  const rigor = where.rigor ?? "quick";
  const crewmate = fakeCrewmate();
  let delivery: ChangeDelivery | undefined;
  const service = () => {
    if (!delivery) throw new Error("The change delivery is wired after the harness.");
    return delivery;
  };
  const at = setup(crewmate, {
    realWorkspace: true,
    prepareChange: (id, input) => service().publication.preparePresentation(id, input),
    openChange: (id, input) => service().publication.open(id, input),
    mergeCardSteps: (id, story) => service().mergeCard.walk(id, story),
    completionPresentation: (id, revision, selected) =>
      service().publication.completionPresentation(id, revision, selected),
    validateLocalStory: (id) => service().publication.validateLocalStory(id),
    checkChange: (id, input) => service().checkTool.checkForCrew(id, input),
    checkCi: (id) => service().checks.readForOffer(id),
  });
  // Work that merges locally reaches no forge: every ask for one is kept here.
  const forgeAsks: string[] = [];
  delivery = createChangeDelivery({
    tasks: at.tasks,
    repos: at.repos,
    forgeFor: (repo) => {
      forgeAsks.push(repo?.path ?? "none");
      throw new Error("A task that merges locally reads no forge.");
    },
    presentations: new ChangePresentations({
      tasks: at.tasks,
      mediaDir: () => scratchDir("local-rebuild-media-"),
      head: (id) => service().publication.presentationHead(id),
      branch: (id) => service().publication.presentationBranch(id),
    }),
  });
  const { dir } = gitRepo("meter");
  if (where.origin) {
    // The project reads its saved address, while git fetches a bare copy kept in a scratch folder.
    const bare = scratchDir("local-origin-");
    execFileSync("git", ["clone", "-q", "--bare", dir, bare]);
    execFileSync("git", ["-C", dir, "remote", "add", "origin", where.origin]);
    execFileSync("git", ["-C", dir, "config", `url.${bare}.insteadOf`, where.origin]);
  }
  const { repo } = await at.repos.setup({ kind: "adopt", path: dir, name: "meter" });
  at.repos.configure(repo.id, { delivery: "local-only", rigor });
  const { taskId, started } = await at.supervisor.intake.commission({
    title: "Fix the meter",
    intent: intentOf("Fix the meter reading"),
    repoId: repo.id,
    shape: { rigor_ask: rigor },
  });
  await started;
  await tick();
  // The captain's click puts the card's merge through, as with autonomy off.
  vi.spyOn(at.supervisor.facts, "taskAutonomy").mockReturnValue(false);
  const record = at.tasks.get(taskId);
  const worktree = record?.worktreeDir;
  const own = record?.branch;
  const spec = at.specs[0] as CrewmateSpec | undefined;
  if (!worktree || !own || !spec) throw new Error("The task started with no working copy.");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@l", ...args], {
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  const commit = (cwd: string, file: string, text: string, message: string) => {
    writeFileSync(join(cwd, file), text);
    git(cwd, "add", file);
    git(cwd, "commit", "-q", "-m", message);
    return git(cwd, "rev-parse", "HEAD");
  };
  const stage = (base: string, head: string) =>
    stageChangePresentation(
      {
        title: LOCAL_TITLE,
        base,
        head,
        publishable: true,
        why: ["The meter read high."],
        whatChanged: ["The meter reads the true value."],
        before: ["The meter read high."],
        after: ["The meter reads true."],
        views: [],
        noPicture: "This changes a reading, not a view.",
        checked: [{ check: "Meter test", result: "Passed." }],
        verification: ["The meter test passed."],
        risk: METER_RISK,
        requiredActions: [],
        unfinished: [],
      },
      { taskId, worktree, dir: scratchDir("local-rebuild-stage-") },
    );
  const prepare = async (base: string, head: string) =>
    String(await spec.onPrepareChange?.(await stage(base, head)));
  const showMergeCard = async (id: string, story?: Awaited<ReturnType<typeof stage>>) =>
    String(await spec.onShowMergeCard?.({ card: { id }, ...(story ? { story } : {}) }));
  const emitMergeCard = (revision: number) =>
    spec.onCard?.({
      id: "merge-meter",
      presentationRevision: revision,
      title: LOCAL_TITLE,
      body: "",
      requiredActions: [],
      actions: [{ id: "merge", default: true, effect: { kind: "merge", after: "close" } }],
    });
  // The task's own work, then a newer release on the project's main branch.
  const start = git(worktree, "rev-parse", "HEAD");
  const oldHead = commit(
    worktree,
    "meter.ts",
    "export const meter = 1;\n",
    "fix(meter): read true",
  );
  return {
    at,
    crewmate,
    taskId,
    dir,
    worktree,
    own,
    spec,
    git,
    commit,
    stage,
    prepare,
    showMergeCard,
    emitMergeCard,
    start,
    oldHead,
    forgeAsks,
  };
}

export type LocalTask = Awaited<ReturnType<typeof localTask>>;
