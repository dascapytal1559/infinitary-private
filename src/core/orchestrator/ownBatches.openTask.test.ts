import { describe, expect, it } from "vitest";
import { commitId, standInGit } from "../../../tests/helpers/batchHost";
import {
  approvalOf,
  branchOf,
  type Change,
  home,
  PARSER,
  REPO,
} from "../../../tests/helpers/ownBatchesHome";
import { insertTask } from "../../../tests/helpers/prCiHarness";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import type { CombineInput } from "../batches/combine";

// Intent: INF-1105's goal: "A change built on another task's approved version can be offered and
// merged once that version has merged, even while that task stays open after its merge (merge
// effect after: continue)."
describe("a change built on a version that merged while its task stays open, wired to the task record", () => {
  const NEXT = commitId("parser-next");
  const PANEL: Change = {
    id: "panel06",
    title: "feat(panel): show the parsed dates",
    head: commitId("panel06"),
  };

  /** The parser's version approved, then a panel built on it, approved and in line. */
  async function built(read: (input: CombineInput) => void = () => {}) {
    const at = home((forge) => {
      const git = standInGit(forge);
      return {
        ...git,
        combine: async (input: CombineInput) => {
          read(input);
          return git.combine(input);
        },
      };
    });
    insertTask(at.tasks, { id: PARSER.id, repoId: REPO, branch: branchOf(PARSER) });
    seedDelivery(at.tasks, PARSER.id, { mergeAuthorization: approvalOf(PARSER) });
    insertTask(at.tasks, {
      id: PANEL.id,
      repoId: REPO,
      branch: branchOf(PANEL),
      shape: {
        kind: "implement",
        built_on: { task: PARSER.id, branch: branchOf(PARSER), head: PARSER.head },
      },
    });
    seedDelivery(at.tasks, PANEL.id, { mergeAuthorization: approvalOf(PANEL) });
    return {
      ...at,
      /** The parser's merge as the app records one whose card said the task continues. */
      merge: () =>
        seedDelivery(at.tasks, PARSER.id, {
          mergeAuthorization: approvalOf(PARSER, {
            status: "consumed",
            receipt: { head: PARSER.head, sha: commitId("parser landed"), at: 5 },
          }),
        }),
      join: () =>
        at.enqueue({
          taskId: PANEL.id,
          branch: branchOf(PANEL),
          head: PANEL.head,
          title: PANEL.title,
          body: "",
          at: 1,
          base: branchOf(PARSER),
          after: PARSER.id,
        }),
    };
  }

  it("holds the change until that version merges, then carries it while the task is still open", async () => {
    const at = await built();
    await at.join();
    await at.pass();
    expect(at.members()).toBeUndefined();

    at.merge();
    await at.pass();
    expect(at.tasks.get(PARSER.id)?.status).toBe("active");
    expect(at.members()).toEqual([PANEL.id]);
  });

  it("carries it beside that task's next version, held only to the version that merged", async () => {
    const read: ReturnType<NonNullable<CombineInput["mergedBase"]>>[] = [];
    const at = await built((input) => {
      for (const change of input.changes) if (change.after) read.push(input.mergedBase?.(change));
    });
    at.merge();
    const next = { ...PARSER, head: NEXT };
    seedDelivery(at.tasks, PARSER.id, {
      mergeAuthorization: approvalOf(next, { id: "approval-next" }),
    });
    // Each joining starts a pass, so both join before the first one's batch forms.
    await Promise.all([
      at.join(),
      at.enqueue({
        taskId: PARSER.id,
        branch: branchOf(PARSER),
        head: NEXT,
        title: PARSER.title,
        body: "",
        at: 2,
      }),
    ]);
    await at.pass();
    expect(at.members()).toEqual([PANEL.id, PARSER.id]);
    expect(read[0]).toEqual({
      head: PARSER.head,
      versions: [NEXT],
      landed: commitId("parser landed"),
      subject: `${PARSER.id} on ${branchOf(PARSER)} at ${PARSER.head}`,
    });
  });
});
