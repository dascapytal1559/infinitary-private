/**
 * A task's front card (FORK.md, "A task's front card"; INF-802's approved
 * plan, the captain's answers opens = front-card and talk = thread-only,
 * and INF-804's addition that a task holding one stays open past a choice
 * on its other cards). Each case drives a real CrewSupervisor through the
 * crew harness (tests/helpers/crewHarness.ts): the crewmate marks its
 * dashboard through its own emit_card, and the test reads the stage, the
 * record and the first mate's inbox.
 */
import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { EMIT_CARD_TOOL } from "../pi/cardTool";
import { bindTool } from "../session/tools";
import { FIRSTMATE_RECIPIENT } from "../storage/inboxStore";
import type { CrewmateSpec } from "./crewSession";

fakeCrewTimersEachTest();

const DASHBOARD = {
  id: "dashboard",
  title: "Checkout speed: tonight's readings",
  body: "<p>Goal 1, faster at the slow end: <strong>1.4 s</strong>, aiming for 1 s.</p>",
};
const ROUND_TWO = {
  id: "round-two",
  title: "Start round two of the checkout work?",
  body: "<p>Round one cut the slow end from 2.1 s to 1.4 s. Round two moves the payment step earlier.</p>",
  actions: [
    { id: "start", label: "Start round two", default: true },
    { id: "wait", label: "Not now" },
  ],
};

/** An owner's task, read-only (an answer task, as INF-804 was filed) when asked. */
async function ownerTask(readOnly: boolean) {
  const crewmate = fakeCrewmate();
  const h = setup(crewmate, {
    ...(readOnly
      ? {
          classifier: {
            classify: async () =>
              ({ kind: "research", source: "classifier:test", version: "kc1" }) as const,
          },
        }
      : {}),
  });
  const { taskId } = await h.supervisor.intake.commission({
    title: "Own the checkout speed initiative",
    intent: {
      ...intentOf("own the checkout speed work and report on it"),
      ...(readOnly ? { constraints: [{ kind: "read-only" as const }] } : {}),
    },
  });
  await tick();
  const emitCard = bindTool(EMIT_CARD_TOOL, h.specs.at(-1) as CrewmateSpec);
  const endTurn = async () => {
    crewmate.emit({ type: "turn_end", taskId });
    crewmate.finishPrompt();
    await tick();
  };
  const shown = (title: string) =>
    h.supervisor.cards.snapshot().find((card) => card.title === title) as Card | undefined;
  return { ...h, crewmate, taskId, emitCard, endTurn, shown };
}

describe("a task's front card", () => {
  it("draws no Got it, names the decision waiting, and a press of its button reads nothing", async () => {
    const h = await ownerTask(false);
    await h.emitCard.run({ ...DASHBOARD, front: true });
    await h.emitCard.run(ROUND_TWO);
    await h.endTurn();
    const dashboard = h.shown(DASHBOARD.title) as Card;
    const decision = h.shown(ROUND_TWO.title) as Card;
    expect(dashboard.noteDone).toBeUndefined();
    expect(dashboard.front).toEqual({ waiting: { id: decision.id, title: ROUND_TWO.title } });
    expect(decision.front).toBeUndefined();
    h.supervisor.pressNote(dashboard.id);
    expect(h.supervisor.cards.has(dashboard.id)).toBe(true);
  });

  it("keeps its mark across a revision, and refuses actions on it", async () => {
    const h = await ownerTask(false);
    await h.emitCard.run({ ...DASHBOARD, front: true });
    await h.emitCard.run({ ...DASHBOARD, body: "<p>Goal 1: <strong>1.2 s</strong>.</p>" });
    await h.endTurn();
    expect(h.shown(DASHBOARD.title)?.front).toEqual({});
    await expect(h.emitCard.run({ ...DASHBOARD, actions: ROUND_TWO.actions })).rejects.toThrow(
      "a front card takes no actions",
    );
    await h.emitCard.run({ ...DASHBOARD, front: false });
    await h.endTurn();
    expect(h.shown(DASHBOARD.title)?.front).toBeUndefined();
    expect(h.shown(DASHBOARD.title)?.noteDone).toBeDefined();
  });

  it("leaves when its task ends, where an ordinary note outlives the close", async () => {
    const h = await ownerTask(false);
    await h.emitCard.run({ ...DASHBOARD, front: true });
    await h.emitCard.run({
      id: "fact",
      title: "The slow end is the payment step",
      body: "<p>Measured.</p>",
    });
    await h.endTurn();
    const dashboard = h.shown(DASHBOARD.title) as Card;
    h.supervisor.cards.retireTaskCards(h.taskId, "done", { keepNotes: true });
    expect(h.supervisor.cards.has(dashboard.id)).toBe(false);
    expect(h.shown("The slow end is the payment step")).toBeDefined();
  });

  it("keeps an answer task open past the captain's choice on its other card, and still hands the first mate the choice", async () => {
    const h = await ownerTask(true);
    expect(h.tasks.get(h.taskId)?.shape).toMatchObject({ deliverable: "answer" });
    await h.emitCard.run({ ...DASHBOARD, front: true });
    await h.emitCard.run(ROUND_TWO);
    await h.endTurn();
    const decision = h.shown(ROUND_TWO.title) as Card;
    h.supervisor.cardActions.act(decision.id, "start");
    await tick();
    expect(h.tasks.get(h.taskId)?.status).toBe("active");
    expect(h.shown(DASHBOARD.title)).toBeDefined();
    const handoffs = h.inbox
      .pending(FIRSTMATE_RECIPIENT)
      .map((row) => row.facts)
      .filter((facts) => facts?.kind === "answer-closed");
    expect(handoffs).toEqual([
      expect.objectContaining({
        handoff: expect.objectContaining({
          choice: expect.objectContaining({ id: "start" }),
          close: expect.objectContaining({ status: "open", reason: "front-card" }),
        }),
      }),
    ]);
  });
});
