import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { describe, expect, it, vi } from "vitest";
import { fakeCrewTimersEachTest, tick } from "../../../tests/helpers/crewHarness";
import { LOCAL_TITLE, localTask } from "../../../tests/helpers/crewHarnessLocal";
import { noSurfaceProof } from "../../../tests/helpers/liveValidation";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";

// Intent: the bug this file's fix closes: a Careful task that merges locally, in a clone with a
// GitHub remote, whose landing the project's newer work refused could neither declare its
// repaired version (check_change answered that the work "never has a PR") nor show its merge
// card again ("The repair needs a verified declaration").

// Real git, not about the utility-QoS clamp (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);
fakeCrewTimersEachTest();

// A start, real git, two clicks and a local merge chained (docs/test-cohorts.md).
vi.setConfig({ testTimeout: 10_000 });

describe("a Careful change that merges locally, refused by a conflict at its landing", () => {
  it.each([
    {
      outcome: "declares its repaired version, shows its merge card again and lands",
      clone: "a clone with a GitHub remote",
      origin: "https://github.com/o/meter.git",
    },
    {
      outcome: "declares its repaired version, shows its merge card again and lands",
      clone: "a project with no remote",
      origin: undefined,
    },
    {
      outcome: "refuses the declaration, because the approval names a pull request",
      clone: "a clone with a GitHub remote, approved for pull request 7",
      origin: "https://github.com/o/meter.git",
      prNumber: 7,
    },
  ])("$outcome: $clone", async (where) => {
    const lab = await localTask({ rigor: "reviewed", origin: where.origin });
    const { at, taskId, dir, worktree, git } = lab;
    seedDelivery(at.tasks, taskId, {
      reviewSha: lab.oldHead,
      reviewVerdict: "pass",
      liveValidation: noSurfaceProof(lab.oldHead),
    });
    const mergeCard = () => at.cards().find((card) => card.title === LOCAL_TITLE) as Card;
    expect(
      await lab.showMergeCard("merge-meter", await lab.stage(lab.start, lab.oldHead)),
    ).toContain("Showed the merge card from story revision 1");

    // The project's main gains another reading of the same line, so the click lands nothing.
    const newMain = lab.commit(dir, "meter.ts", "export const meter = 2;\n", "feat: count twice");
    lab.crewmate.finishPrompt();
    await tick();
    at.supervisor.cardActions.act(mergeCard().id, "merge");
    await vi.waitFor(() =>
      expect(at.tasks.timeline(taskId).map((event) => event.text)).toContainEqual(
        expect.stringMatching(/conflict/i),
      ),
    );
    expect(git(dir, "rev-parse", "main")).toBe(newMain);

    // Told to bring it up to date, the crewmate rebases and settles the conflict. The card then
    // waits for the declaration.
    await at.supervisor.steer.steerCrewmate(taskId, "bring it up to date");
    expect(() => git(worktree, "rebase", "main")).toThrow();
    writeFileSync(join(worktree, "meter.ts"), "export const meter = 1;\n");
    git(worktree, "add", "meter.ts");
    git(worktree, "-c", "core.editor=true", "rebase", "--continue");
    const repaired = git(worktree, "rev-parse", "HEAD");
    // Every revision of a story keeps the starting commit its first one named.
    const story = await lab.stage(lab.start, repaired);
    expect(await lab.showMergeCard("merge-meter", story)).toContain(
      "The repair needs a verified declaration",
    );

    if (where.prNumber !== undefined) {
      // An approval that named a pull request is a hosted merge's, never a local one's.
      const [approval] = at.tasks.get(taskId)?.delivery?.carefulApprovals ?? [];
      if (!approval) throw new Error("the captain's click recorded no approval");
      seedDelivery(at.tasks, taskId, {
        prNumber: where.prNumber,
        carefulApprovals: [
          { ...approval, target: { ...approval.target, prNumber: where.prNumber } },
        ],
      });
      const refused = await lab.spec.onCheckChange?.({
        conflictRepair: {
          fromHead: lab.oldHead,
          toHead: repaired,
          newBase: newMain,
          impact: "none",
          changedPaths: [],
          evidence: "The change still sets the meter's one line to the approved value.",
          validation: "Ran the meter test at the repaired version.",
        },
      });
      expect(refused).not.toContain("Local repair recorded");
      return;
    }
    expect(
      await lab.spec.onCheckChange?.({
        conflictRepair: {
          fromHead: lab.oldHead,
          toHead: repaired,
          newBase: newMain,
          impact: "none",
          changedPaths: [],
          evidence: "The change still sets the meter's one line to the value the captain approved.",
          validation: "Ran the meter test at the repaired version.",
        },
      }),
    ).toContain("Local repair recorded for review history only. No merge permission carries.");
    expect(await lab.showMergeCard("merge-meter", story)).toContain("Showed the merge card");

    // Only the captain's new click lands the repaired version.
    lab.crewmate.finishPrompt();
    await tick();
    expect(git(dir, "rev-parse", "main")).toBe(newMain);
    at.supervisor.cardActions.act(mergeCard().id, "merge");
    await vi.waitFor(() =>
      expect(at.tasks.get(taskId)).toMatchObject({ status: "done", closedReason: "landed" }),
    );
    expect(git(dir, "rev-parse", "main")).toBe(repaired);
    expect(lab.forgeAsks).toEqual([]);
  });
});
