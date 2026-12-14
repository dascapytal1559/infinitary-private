import { modelNames } from "@shared/modelDisplayName";
import { type SlotModelView, TRACKED_FAMILIES } from "@shared/modelSlots";
import { taskFactsOf } from "@shared/taskFacts";
import type { TaskView } from "@shared/tasks";
import { describe, expect, it } from "vitest";
import { crewFacts, crewLabels } from "./useCrewBoard";

const rule = TRACKED_FAMILIES.openrouter;
if (!rule || rule === "every" || !rule.ids[1]) throw new Error("Missing OpenRouter example");

const model: SlotModelView = {
  provider: "openrouter",
  providerLabel: "OpenRouter",
  id: rule.ids[1],
  label: "Anthropic: Claude Opus Latest",
  slots: [],
};
const task = {
  id: "crew",
  kind: "work" as const,
  status: "active" as const,
  model: `${model.provider}/${model.id}`,
};

const BOTH = { titles: true, models: true };

/**
 * The captain asked for "a two or three word description of the work title"
 * on each home page worker, with "just … the model name and version number"
 * for its model and a switch for each; the approved plan shows work filed
 * without a short title as its model alone.
 */
describe("crew label projection", () => {
  it("follows the assigned offering without changing the task or catalog", () => {
    expect(crewLabels([task], modelNames([model]), BOTH)).toEqual({
      crew: { model: "Opus Latest" },
    });
    expect(task.model).toBe(`${model.provider}/${model.id}`);
    expect(model.label).toBe("Anthropic: Claude Opus Latest");
  });
  it("replaces the name on a reroute and follows a late catalog", () => {
    const rerouted = { ...task, model: "custom/new-model" };
    expect(crewLabels([rerouted], modelNames([model]), BOTH)).toEqual({
      crew: { model: "new-model" },
    });
    const custom = {
      ...model,
      provider: "custom",
      id: "new-model",
      label: "Research: Preview build",
    };
    expect(crewLabels([rerouted], modelNames([model, custom]), BOTH)).toEqual({
      crew: { model: "Research: Preview build" },
    });
  });
  it("never invents an assignment and excludes non-crew or closed work", () => {
    const titled = { ...task, shortTitle: "Setup guide" };
    expect(crewLabels([{ ...task, model: null }], modelNames([model]), BOTH)).toEqual({});
    expect(crewLabels([{ ...titled, model: null }], modelNames([model]), BOTH)).toEqual({
      crew: { title: "Setup guide" },
    });
    expect(
      crewLabels(
        [
          { ...titled, status: "done" },
          { ...titled, id: "question", kind: "question" },
        ],
        modelNames([model]),
        BOTH,
      ),
    ).toEqual({});
  });
  it("shows each line by its own switch, and work without a short title by its model alone", () => {
    const board = [
      { ...task, id: "titled", shortTitle: "Setup guide" },
      { ...task, id: "older" },
    ];
    const shown = (titles: boolean, models: boolean) =>
      crewLabels(board, modelNames([model]), { titles, models });
    expect(shown(true, true)).toEqual({
      titled: { title: "Setup guide", model: "Opus Latest" },
      older: { model: "Opus Latest" },
    });
    expect(shown(true, false)).toEqual({ titled: { title: "Setup guide" } });
    expect(shown(false, true)).toEqual({
      titled: { model: "Opus Latest" },
      older: { model: "Opus Latest" },
    });
    expect(shown(false, false)).toEqual({});
  });
});

describe("crew summary facts", () => {
  const row = {
    ...task,
    key: "DEMO-14",
    projectId: "demo",
    parentId: null,
    title: "Refactor the sign-in flow",
    goal: null,
    priority: 2,
    activity: "idle" as const,
    tier: null,
    closedReason: null,
    startPolicy: "when-ready" as const,
    flags: { blocked: false, held: false, needsYou: false, ready: true },
    blockedBy: [],
    blocks: [],
    children: { total: 0, closed: 0 },
    assignee: "crewmate 3",
    repo: null,
    delivery: null,
    outcomeSummary: null,
    waitingCardId: null,
    createdAt: 1,
    updatedAt: 1,
    startedAt: 1,
    closedAt: null,
  } satisfies TaskView;
  const names = modelNames([model]);
  it("carries each crewmate's row and the one name lookup into the shared projection", () => {
    const facts = crewFacts(
      [{ ...row, tier: "high", workPosture: { state: "active", reason: "checks" } }],
      names,
    );
    const crew = facts.crew;
    if (!crew) throw new Error("The crewmate has no summary");
    expect(taskFactsOf(crew.task, crew.modelName)).toEqual({
      key: "DEMO-14",
      title: "Refactor the sign-in flow",
      status: { mark: "working", word: "Working", reason: "Waiting for checks", wait: "checks" },
      // The board paints at once; Now waits for the record's read.
      now: undefined,
      model: "Claude Opus Latest",
      tier: "high",
      reasoning: null,
      reason: null,
      // Why this model is the record's read alone (INF-1714).
      why: null,
      delivery: null,
      // The task's own browser is the record's read alone.
      browser: null,
      priority: null,
    });
  });
  it("has an entry only for crew in orbit", () => {
    expect(
      crewFacts(
        [
          { ...row, status: "done" },
          { ...row, id: "question", kind: "question" },
        ],
        names,
      ),
    ).toEqual({});
  });
});
