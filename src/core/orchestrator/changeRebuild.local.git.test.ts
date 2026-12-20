import type { Card } from "@shared/cards";
import { describe, expect, it, vi } from "vitest";
import { fakeCrewTimersEachTest, tick } from "../../../tests/helpers/crewHarness";
import {
  type LocalTask,
  localTask,
  LOCAL_TITLE as TITLE,
} from "../../../tests/helpers/crewHarnessLocal";
import { LOCAL_BRANCH_WORDS } from "./changePublication";
import { REBUILD_WORDS } from "./changeRebuild";

// Intent: outside report #1119, reproduced by INF-12577 and fixed by INF-12904's goal: "Let
// check_change rebuild move a local-only task's branch, and make prepare_change and the local
// merge card name a mismatch between the checked-out branch and the task's branch." The
// reporter's crewmate moved a local-only task's work onto a newer release on a new branch:
// prepare_change saved a story the merge card never read, the merge card's refusal named no
// branch, and the rebuild declaration answered that the task has no CI to check.
//
// Over real git in a project set to merge locally (tests/helpers/crewHarnessLocal.ts).

// Real git, not about the utility-QoS clamp (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);
fakeCrewTimersEachTest();

// The first case chains a start, real git, a move and a local merge: 1.6 s at its fastest
// (docs/test-cohorts.md).
vi.setConfig({ testTimeout: 10_000 });

const NEW = "inf/meter-on-newer-main";
const evidence = "Rebuilt the meter fix on the newer main instead of rebasing the old branch.";

/** main gains a newer release, and the crewmate brings its work onto it on a new branch. */
function rebuildOnNewerMain(lab: LocalTask): { newMain: string; newHead: string } {
  const { git, dir, worktree, commit, oldHead } = lab;
  const newMain = commit(dir, "release.txt", "0.8.18\n", "chore(release): newer release");
  git(worktree, "switch", "-q", "-c", NEW, "main");
  git(worktree, "cherry-pick", oldHead);
  return { newMain, newHead: git(worktree, "rev-parse", "HEAD") };
}

describe("a task that merges locally, rebuilt on a new branch (#1119)", () => {
  it("names both branches until the rebuild is declared, then shows its merge card and lands the new branch", async () => {
    const lab = await localTask();
    const { at, taskId, own, dir, worktree, git } = lab;
    // A story on the task's own branch first, as the reporter's crewmate may have had.
    expect(await lab.prepare(lab.start, lab.oldHead)).toContain("Prepared presentation 1");
    const { newMain, newHead } = rebuildOnNewerMain(lab);

    // check_change's reading names both branches and the declaration.
    const reading = await lab.spec.onCheckChange?.();
    expect(reading).toContain(LOCAL_BRANCH_WORDS.elsewhere(own, NEW));
    // prepare_change on the new branch saves nothing and says why.
    expect(await lab.prepare(newMain, newHead)).toBe(LOCAL_BRANCH_WORDS.prepare(own, NEW));
    expect(at.tasks.delivery.changePresentation(taskId, NEW)).toBeUndefined();
    // show_merge_card and emit_card name both branches instead of a pull request.
    const refused = await lab.showMergeCard("merge-meter", await lab.stage(newMain, newHead));
    expect(refused).toContain(LOCAL_BRANCH_WORDS.card(own, NEW, true));
    expect(refused).not.toContain("pull request");
    await expect(lab.emitMergeCard(1)).rejects.toThrow(LOCAL_BRANCH_WORDS.elsewhere(own, NEW));
    expect(at.cards().some((card) => card.title === TITLE)).toBe(false);

    // The declaration moves the task's change to the new branch, keeping the old one.
    const moved = await lab.spec.onCheckChange?.({ rebuild: { branch: NEW, evidence } });
    expect(moved).toBe(REBUILD_WORDS.movedLocal(own, lab.oldHead, NEW));
    expect(at.tasks.get(taskId)?.branch).toBe(NEW);
    expect(at.tasks.get(taskId)?.delivery?.formerBranches).toEqual([
      { branch: own, head: lab.oldHead, at: expect.any(Number) },
    ]);
    expect(git(dir, "rev-parse", own)).toBe(lab.oldHead);
    expect(git(dir, "config", "--get", `branch.${NEW}.infinitaryTask`)).toBe(taskId);
    expect(await lab.spec.onCheckChange?.()).not.toContain(NEW);

    // Its story is prepared on the new branch, and its merge card shows.
    expect(await lab.prepare(newMain, newHead)).toContain("Prepared presentation 1");
    expect(await lab.showMergeCard("merge-meter")).toContain(
      "Showed the merge card from story revision 1",
    );
    await tick();
    const card = at.cards().find((entry) => entry.title === TITLE) as Card;
    expect(card.actions.filter((action) => action.effect?.kind === "merge")).toHaveLength(1);

    // The captain's click lands the rebuilt branch in the project's main branch.
    lab.crewmate.finishPrompt();
    await tick();
    at.supervisor.cardActions.act(card.id, "merge");
    await vi.waitFor(() =>
      expect(at.tasks.get(taskId)).toMatchObject({ status: "done", closedReason: "landed" }),
    );
    expect(git(dir, "rev-parse", "main")).toBe(newHead);
    expect(git(worktree, "show", "main:meter.ts")).toBe("export const meter = 1;");
    expect(lab.forgeAsks).toEqual([]);
  });

  it("refuses the branch its local merge lands in, moving nothing", async () => {
    const lab = await localTask();
    const { at, taskId, own, dir, worktree, git } = lab;
    // The project's folder lets go of main, so the working copy can check it out.
    git(dir, "checkout", "-q", "--detach");
    git(worktree, "switch", "-q", "main");

    const answer = await lab.spec.onCheckChange?.({ rebuild: { branch: "main", evidence } });

    expect(answer).toBe(REBUILD_WORDS.workGoesInto("main"));
    expect(at.tasks.get(taskId)?.branch).toBe(own);
    expect(git(dir, "config", "--get", `branch.${own}.infinitaryTask`)).toBe(taskId);
    expect(lab.forgeAsks).toEqual([]);
  });

  it("names the task's branch, not a pull request, when its merge card has no story", async () => {
    const lab = await localTask();

    await expect(lab.emitMergeCard(1)).rejects.toThrow(
      `This task's branch ${lab.own} has no prepared story. Prepare it with prepare_change before showing its merge card or merging.`,
    );
    expect(lab.at.cards().some((card) => card.title === TITLE)).toBe(false);
  });
});
