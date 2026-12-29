/**
 * Bringing back a note closed with Got it. The captain's words: "at the
 * moment we cant seem to bring back notes that we accidentally "Got it" on.
 * we lose thread and maybe other things." Their answer on the plan's card
 * was both ways back: a quick undo, and a button on the closed note with no
 * time limit. Each case drives a real CrewSupervisor: the crewmate raises
 * its note through its own tool, the captain presses it, and the test reads
 * the stack, the thread, the record and what the crewmate heard.
 */
import { type Card, withAnythingElse } from "@shared/cards";
import { NOTE_UNDO_WINDOW_MS } from "@shared/noteReturn";
import { describe, expect, it } from "vitest";
import {
  type FakeCrewmate,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  fakeQueuedSteerCrewmate,
  intentOf,
} from "../../../tests/helpers/crewHarness";
import {
  idleLadderHarness,
  settle,
  wakesThroughInbox,
} from "../../../tests/helpers/idleLadderHarness";
import { EMIT_CARD_TOOL } from "../pi/cardTool";
import { bindTool } from "../session/tools";
import { type AskThread, askEndingOf } from "./askEnding";
import type { CrewmateSpec } from "./crewSession";

fakeCrewTimersEachTest();

const NOTE = {
  id: "meter-reads",
  title: "The meter reads kilowatt hours",
  body: "<p>The meter sends kilowatt hours, so the chart needs no conversion.</p>",
};
const ASK = "which unit does the meter send?";
const REPLY = "Does the old meter send the same unit?";

describe("a note closed with Got it, brought back", () => {
  const { clock, clockedSetup } = idleLadderHarness();

  async function crewmateWithNote(crewmate: FakeCrewmate = fakeCrewmate()) {
    const h = wakesThroughInbox(clockedSetup(crewmate));
    const { taskId } = await h.supervisor.intake.commission({
      title: "Find the meter's unit",
      intent: intentOf(ASK),
    });
    h.tasks.capture.openAsk({ id: "asked", text: ASK });
    h.tasks.capture.attachAsk("asked", taskId, "tool:spawn_crewmate");
    h.tasks.capture.closeAsk("asked", "closed");
    clock.now += 1_000;
    await settle();
    const emitCard = bindTool(EMIT_CARD_TOOL, h.specs.at(-1) as CrewmateSpec);
    const emitted = await emitCard.run({ ...NOTE, answering: true });
    const { cards } = h.supervisor;
    const note = () => cards.snapshot().find((card) => card.title.startsWith("The meter"));
    const id = (note() as Card).id;
    const endTurn = async () => {
      crewmate.emit({ type: "turn_end", taskId });
      crewmate.finishPrompt();
      await settle();
    };
    const accepted = () => h.tasks.capture.getAsk("asked")?.answerCardId ?? null;
    const heard = () => crewmate.promptCalls.join("\n");
    return { ...h, crewmate, taskId, emitCard, emitted, cards, note, id, endTurn, accepted, heard };
  }

  it("returns the same note with its thread, and the message it had answered is open again", async () => {
    const h = await crewmateWithNote();
    h.supervisor.cardActions.replyToCard(h.id, REPLY);
    await settle();
    h.supervisor.pressNote(h.id);
    expect(h.note()).toBeUndefined();
    expect(h.accepted()).toBe(h.id);
    expect(h.cards.past(h.id)?.bringBack).toBe(true);

    expect(h.supervisor.cardActions.bringBackNote(h.id)).toEqual({ card: h.id });

    expect(h.note()).toMatchObject({ id: h.id, title: NOTE.title, body: NOTE.body });
    expect(h.cards.thread(h.id).messages.map((line) => line.text)).toContain(REPLY);
    expect(h.accepted()).toBeNull();
    expect(h.cards.past(h.id)).toBeUndefined();
  });

  it("comes back long after the minute the quick undo keeps", async () => {
    const h = await crewmateWithNote();
    h.supervisor.pressNote(h.id);
    clock.now += NOTE_UNDO_WINDOW_MS * 60 * 24;
    expect(h.supervisor.cardActions.bringBackNote(h.id)).toEqual({ card: h.id });
    expect(h.note()?.id).toBe(h.id);
  });

  it("reopens the message a note answered when its Got it was pressed before presses kept what they recorded", async () => {
    const h = await crewmateWithNote();
    h.supervisor.pressNote(h.id);
    expect(h.accepted()).toBe(h.id);
    const older = h.db
      .prepare(
        "UPDATE card_observations SET payload_json = json_remove(payload_json, '$.gotIt') WHERE card_id = ? AND json_type(payload_json, '$.gotIt') IS NOT NULL",
      )
      .run(h.id);
    expect(older.changes).toBe(1);

    expect(h.supervisor.cardActions.bringBackNote(h.id)).toEqual({ card: h.id });

    expect(h.accepted()).toBeNull();
  });

  it("is never raised by its author while closed, and takes its updates once the captain brought it back", async () => {
    const h = await crewmateWithNote();
    h.supervisor.pressNote(h.id);
    const update = { ...NOTE, title: "The meter reads watt hours", answering: true };
    await expect(h.emitCard.run(update)).rejects.toThrow("only the captain can bring it back");
    expect(h.note()).toBeUndefined();

    h.supervisor.cardActions.bringBackNote(h.id);
    await h.emitCard.run(update);
    // A new version of a card in front of the captain is drawn once its author's turn ends.
    await h.endTurn();
    expect(h.note()).toMatchObject({ id: h.id, title: "The meter reads watt hours" });
  });

  it("takes back the word of the press its crewmate has not read, and says nothing more", async () => {
    // A crewmate that takes words only between turns leaves the press's line unread while it works.
    const h = await crewmateWithNote(fakeQueuedSteerCrewmate());
    h.supervisor.pressNote(h.id);
    await settle();
    expect(h.inbox.allFor(h.taskId).map((row) => row.facts?.kind)).toEqual(["card-closed"]);
    h.supervisor.cardActions.bringBackNote(h.id);
    await h.endTurn();
    await h.supervisor.steer.steerCrewmate(h.taskId, "Check the old meter too.");
    await settle();
    expect(h.heard()).toContain("Check the old meter too.");
    expect(h.heard()).not.toContain("pressed Got it on your note");
    expect(h.heard()).not.toContain("brought back your note");
  });

  it("tells a crewmate that read the press that the note is open again, once, on its next turn and with no turn of its own", async () => {
    const h = await crewmateWithNote();
    await h.endTurn();
    h.supervisor.pressNote(h.id);
    await settle();
    expect(h.heard()).toContain("pressed Got it on your note");
    await h.endTurn();
    const turns = h.crewmate.promptCalls.length;

    h.supervisor.cardActions.bringBackNote(h.id);
    await settle();
    expect(h.crewmate.promptCalls).toHaveLength(turns);

    await h.supervisor.steer.steerCrewmate(h.taskId, "Check the old meter too.");
    await settle();
    expect(h.crewmate.promptCalls.at(-1)).toContain("brought back your note");
    await h.endTurn();
    await h.supervisor.steer.steerCrewmate(h.taskId, "And the spare one.");
    await settle();
    expect(h.crewmate.promptCalls.at(-1)).toContain("And the spare one.");
    expect(h.crewmate.promptCalls.at(-1)).not.toContain("brought back your note");
  });

  it("leaves the words sent with Got it sent, in the note's thread and with its crewmate", async () => {
    const h = await crewmateWithNote(fakeQueuedSteerCrewmate());
    h.supervisor.pressNote(h.id, undefined, { answers: withAnythingElse([], REPLY) });
    await settle();
    h.supervisor.cardActions.bringBackNote(h.id);
    expect(h.cards.thread(h.id).messages.map((line) => line.text)).toContain(REPLY);
    await h.endTurn();
    expect(h.heard()).toContain(REPLY);
  });

  it("returns after its task closed, stays up, and its replies go to the first mate", async () => {
    const h = await crewmateWithNote();
    await h.endTurn();
    h.supervisor.pressNote(h.id);
    await settle();
    await h.endTurn();
    h.tasks.close(h.taskId, { status: "done", reason: "answered", actor: "firstmate" });
    const toFirstmate: [string, string][] = [];
    h.supervisor.setFirstmateHooks({
      notifyOp: () => null,
      retryConverse: () => undefined,
      converseAboutCard: (cardId, text) => void toFirstmate.push([cardId, text]),
    });

    expect(h.supervisor.cardActions.bringBackNote(h.id)).toEqual({ card: h.id });
    clock.now += NOTE_UNDO_WINDOW_MS;
    h.supervisor.watch.reconcileIdle(clock.now);
    await settle();
    expect(h.note()?.id).toBe(h.id);

    h.supervisor.cardActions.replyToCard(h.id, REPLY);
    await settle();
    expect(toFirstmate).toEqual([[h.id, expect.stringContaining(REPLY)]]);
  });

  it("gives a message back to the earlier note that had answered it, when a later Got it took it over", async () => {
    const h = await crewmateWithNote();
    h.supervisor.pressNote(h.id);
    clock.now += 1_000;
    await h.emitCard.run({
      id: "meter-reads-again",
      title: "The spare meter reads kilowatt hours too",
      body: "<p>Both meters send the same unit.</p>",
      answering: true,
    });
    const second = h.cards.snapshot().find((card) => card.title.startsWith("The spare")) as Card;
    h.supervisor.pressNote(second.id);
    expect(h.accepted()).toBe(second.id);
    h.supervisor.cardActions.bringBackNote(second.id);
    expect(h.accepted()).toBe(h.id);
  });

  it("closes again on the next Got it, and comes back again", async () => {
    const h = await crewmateWithNote();
    h.supervisor.pressNote(h.id);
    h.supervisor.cardActions.bringBackNote(h.id);
    h.supervisor.pressNote(h.id);
    expect(h.note()).toBeUndefined();
    expect(h.accepted()).toBe(h.id);
    expect(h.supervisor.cardActions.bringBackNote(h.id)).toEqual({ card: h.id });
    expect(h.accepted()).toBeNull();
  });

  // docs/task-capture.md, "A card that can answer it": a card counts "only when it was shown since the message".
  async function questionBetweenPressAndReturn() {
    const h = await crewmateWithNote();
    h.supervisor.pressNote(h.id);
    clock.now += 1_000;
    h.tasks.capture.openAsk({ id: "later", text: "And which unit does the old meter send?" });
    h.tasks.capture.attachAsk("later", h.taskId, "tool:steer_crewmate");
    h.tasks.capture.closeAsk("later", "closed");
    clock.now += 1_000;
    h.supervisor.cardActions.bringBackNote(h.id);
    const later = () => {
      const ending = askEndingOf(h.tasks, h.cards);
      return ending.state(ending.thread("later") as AskThread);
    };
    return { ...h, later };
  }

  it("does not answer a question sent after its Got it by coming back, being seen or being pressed again", async () => {
    const h = await questionBetweenPressAndReturn();
    h.tasks.close(h.taskId, { status: "done", reason: "answered", actor: "firstmate" });
    expect(h.later()).toEqual({ kind: "missing" });

    clock.now += 1_000;
    const { lifecycleId, currentUpdateId } = h.note() as Card;
    h.cards.seenUpdate(h.id, lifecycleId as string, currentUpdateId as string);
    expect(h.cards.seenCards(h.taskId)).toHaveLength(1);
    h.supervisor.pressNote(h.id);
    expect(h.accepted()).toBe(h.id);
    expect(h.later()).toEqual({ kind: "missing" });

    h.supervisor.cardActions.bringBackNote(h.id);
    expect(h.later()).toEqual({ kind: "missing" });
  });

  it("answers that question once its author revises it after the return", async () => {
    const h = await questionBetweenPressAndReturn();
    clock.now += 1_000;
    await h.emitCard.run({ ...NOTE, title: "The meter and the old one send kWh", answering: true });
    await h.endTurn();
    h.supervisor.pressNote(h.id);
    expect(h.tasks.capture.getAsk("later")?.answerCardId).toBe(h.id);
  });

  it("marks the press Reverted in the conversation, and offers the way back only on the press that closed the note", async () => {
    const h = await crewmateWithNote();
    const presses = () =>
      h.tasks.capture
        .conversation()
        .rounds.flatMap((round) =>
          round.kind === "choice"
            ? [{ label: round.label, bringBack: round.bringBack, takenBack: round.takenBack }]
            : [],
        );
    h.supervisor.pressNote(h.id);
    expect(presses()).toEqual([{ label: "Got it", bringBack: true, takenBack: undefined }]);
    h.supervisor.cardActions.bringBackNote(h.id);
    expect(presses()).toEqual([{ label: "Got it", bringBack: undefined, takenBack: true }]);
    clock.now += 1_000;
    h.supervisor.pressNote(h.id);
    expect(presses()).toEqual([
      { label: "Got it", bringBack: true, takenBack: undefined },
      { label: "Got it", bringBack: undefined, takenBack: true },
    ]);
  });

  it("leaves a decision and a card it does not know closed, and says why", async () => {
    const h = await crewmateWithNote();
    const decision = h.cards.addFirstmateCard({
      title: "Which unit should the chart show?",
      body: "<p>Both fit.</p>",
      actions: [
        { id: "kwh", label: "Kilowatt hours", default: true },
        { id: "wh", label: "Watt hours" },
      ],
    });
    h.supervisor.cardActions.act(decision, "kwh");
    expect(h.supervisor.cardActions.bringBackNote(decision)).toEqual({
      refusal: "Only a note you closed with Got it comes back. This card closed another way.",
    });
    expect(h.supervisor.cardActions.bringBackNote("card-nowhere")).toEqual({
      refusal: "This note is no longer kept, so it can't come back.",
    });
  });

  it("leaves an answer the captain pressed Done on closed, since that press closed its task", async () => {
    const crewmate = fakeCrewmate();
    const h = wakesThroughInbox(clockedSetup(crewmate));
    const { taskId } = await h.supervisor.intake.commission({
      title: "Find the meter's unit",
      intent: { ...intentOf(ASK), constraints: [{ kind: "read-only" as const }] },
    });
    await settle();
    await bindTool(EMIT_CARD_TOOL, h.specs.at(-1) as CrewmateSpec).run({
      ...NOTE,
      answering: true,
    });
    crewmate.emit({ type: "turn_end", taskId });
    crewmate.finishPrompt();
    await settle();
    const id = (h.cards().find((card) => card.taskId === taskId) as Card).id;
    h.supervisor.pressNote(id);
    await settle();
    expect(h.tasks.get(taskId)?.status).toBe("done");
    expect(h.supervisor.cardActions.bringBackNote(id)).toEqual({
      refusal: "Only a note you closed with Got it comes back. This card closed another way.",
    });
    expect(h.supervisor.cards.past(id)?.bringBack).toBeUndefined();
  });
});
