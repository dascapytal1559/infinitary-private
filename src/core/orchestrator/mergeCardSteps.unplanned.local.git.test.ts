import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  emptyValidation,
  type LiveValidation,
  type ValidationScenario,
  validationAssignment,
} from "@shared/liveValidation";
import { describe, expect, it, vi } from "vitest";
import { fakeCrewTimersEachTest, tick } from "../../../tests/helpers/crewHarness";
import {
  codeClearedAt,
  environmentScopeScenario,
  replayAgentsScenario,
} from "../../../tests/helpers/liveValidation";
import { type LocalTask, localTask, TITLE } from "../../../tests/helpers/localMergeTask";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import { crewmateCardPicturesDir } from "../paths";
import { keepValidationEvidence } from "../pi/validationEvidence";
import { recordValidation } from "../tasks/liveValidation";

// Intent: the ask after a reviewed change's merge card was refused with "No live validation run
// is recorded": "A task whose rigor is not Careful, and which planned no live validation, can
// show its merge card once its independent review has passed. A Careful task still waits for its
// live proof."

// The clamp would slow the real git below (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);
fakeCrewTimersEachTest();
// Each case starts a task in a real working copy (docs/test-cohorts.md).
vi.setConfig({ testTimeout: 10_000 });

const reviewed = (
  lab: LocalTask,
  reviewVerdict: "pass" | "findings",
  liveValidation: LiveValidation,
) =>
  seedDelivery(lab.at.tasks, lab.taskId, {
    reviewVerdict,
    reviewSha: lab.oldHead,
    liveValidation,
  });
const show = async (lab: LocalTask) =>
  lab.showMergeCard("merge-meter", await lab.stage(lab.start, lab.oldHead));
const mergeCard = async (lab: LocalTask) => {
  await tick();
  return lab.at.cards().find((card) => card.title === TITLE);
};

describe("the merge card of a reviewed change that planned no live validation", () => {
  it("waits for the review to pass, then shows with no live validation on it", async () => {
    const lab = await localTask(false, "standard");
    reviewed(lab, "findings", codeClearedAt(emptyValidation(), lab.oldHead, 1, []));
    const held = await show(lab);
    expect(held).toContain("waits only for its independent review to pass");
    expect(await mergeCard(lab)).toBeUndefined();

    reviewed(lab, "pass", codeClearedAt(emptyValidation(), lab.oldHead, 2, []));
    expect(await lab.showMergeCard("merge-meter")).toContain("Showed the merge card");
    const card = await mergeCard(lab);
    expect(card?.body).toContain("The meter reads the true value.");
    expect(card?.body).not.toContain("Awaiting live validation");
  });

  it("still waits for live proof when the task is Careful", async () => {
    const lab = await localTask(false, "reviewed");
    reviewed(lab, "pass", codeClearedAt(emptyValidation(), lab.oldHead, 1, []));
    expect(await show(lab)).toContain("Missing (proof): No live validation run is recorded");
    expect(await mergeCard(lab)).toBeUndefined();
  });

  it("still waits for the live proof a task below Careful planned", async () => {
    const lab = await localTask(false, "standard");
    const planned = recordValidation(
      undefined,
      {
        kind: "plan",
        previousRevision: 0,
        reason: "The shadow needs its environment and its replay.",
        scenarios: [environmentScopeScenario, replayAgentsScenario],
      },
      { head: lab.oldHead, deviceId: null, at: 1 },
    );
    reviewed(lab, "pass", codeClearedAt(planned, lab.oldHead, 2, []));
    const story = await lab.stage(lab.start, lab.oldHead);
    const rows = [environmentScopeScenario, replayAgentsScenario].map(({ id, action }) => ({
      id,
      scenario: action,
      evidence: "Not run yet.",
    }));
    const answer = await lab.showMergeCard("merge-meter", { ...story, validationRows: rows });
    expect(answer).toContain("Missing (proof): No live validation run is recorded");
    expect(await mergeCard(lab)).toBeUndefined();
  });
});

// Intent: INF-1321's goal: "When live proof is accepted after a local-only change's story was
// prepared, infinitary-change-axi merge-card shows the merge card in that same call, with the
// accepted results on it."
describe("the merge card of a local change whose live proof is accepted after its story", () => {
  const meterReading: ValidationScenario = {
    id: "meter-reading",
    source: "Fix the meter reading",
    importance: "required",
    action: "Read the meter with one unit through it.",
    expected: "The meter reads 1.",
    adverse: "A meter with nothing through it still reads 0.",
    environment: "The working copy's own meter",
    signal: "The number the meter prints.",
    boundary: "The meter module",
  };

  /** The run that read the meter, its transcript kept, and the review that accepted both. */
  async function accepted(lab: LocalTask, planned: LiveValidation): Promise<LiveValidation> {
    const at = { head: lab.oldHead, deviceId: null };
    writeFileSync(join(lab.worktree, "meter-reading.log"), "meter = 1\n");
    const run = await keepValidationEvidence(
      {
        kind: "run",
        id: "meter-run",
        head: lab.oldHead,
        scenarioRevision: planned.scenarioRevision,
        completion: "complete",
        verdict: "go",
        reason: "The meter read the true value.",
        observations: [
          {
            scenario: meterReading.id,
            result: "pass",
            live: true,
            actual: "The meter printed 1.",
            evidence: ["transcript"],
            standIns: [],
            unproven: [],
            attempted: [],
          },
        ],
        evidence: [
          { id: "transcript", path: "meter-reading.log", description: "What the meter printed" },
        ],
      },
      {
        worktree: lab.worktree,
        dir: crewmateCardPicturesDir(lab.at.paths, lab.taskId),
        taskId: lab.taskId,
      },
    );
    const ran = recordValidation(planned, run, { ...at, at: 2 });
    const assignment = validationAssignment(ran, lab.oldHead);
    return recordValidation(
      ran,
      {
        kind: "review",
        head: lab.oldHead,
        revision: assignment.revision,
        code: "clear",
        coverage: "complete",
        coverageReason: "The reading is the whole ask.",
        effects: [],
        omitted: [],
        verdict: "go",
        reason: "The transcript shows the true value.",
      },
      { ...at, at: 3, reviewer: "reviewer", assignment },
    );
  }

  it("shows in the first call after the proof, with the accepted results on it", async () => {
    const lab = await localTask(false, "reviewed");
    const planned = recordValidation(
      undefined,
      {
        kind: "plan",
        previousRevision: 0,
        reason: "The meter is read live.",
        scenarios: [meterReading],
      },
      { head: lab.oldHead, deviceId: null, at: 1 },
    );
    reviewed(lab, "pass", planned);
    const story = {
      ...(await lab.stage(lab.start, lab.oldHead)),
      validationRows: [
        { id: meterReading.id, scenario: meterReading.action, evidence: "The meter printed 1." },
      ],
    };
    expect(await lab.showMergeCard("merge-meter", story)).toContain("Missing (proof)");
    expect(await mergeCard(lab)).toBeUndefined();

    reviewed(lab, "pass", await accepted(lab, planned));
    expect(await lab.showMergeCard("merge-meter")).toContain(
      "Showed the merge card from story revision 2",
    );
    const card = await mergeCard(lab);
    expect(card?.body).toContain("The meter printed 1.");
    expect(card?.body).toContain("Passed live");
    expect(card?.body).not.toContain("Awaiting live validation");
  });
});
