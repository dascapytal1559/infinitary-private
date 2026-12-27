/**
 * A started task's cards through a switch to another model (INF-11647's
 * approved plan, part ask-keeps-card): the crewmate's card-reply rule now
 * leaves a card up when the captain's words ask to continue the same work
 * on another model, because the switch keeps the task's cards. The first
 * case pins that the host keeps that promise: the card the crewmate raised
 * before the switch, and the picks and words the captain had not sent yet,
 * are still there once the task runs on the new model. The others pin the
 * line the switch writes in those cards' threads.
 */

import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it, vi } from "vitest";
import {
  endTurn,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { readTaskThread } from "../storage/conversationRead";

fakeCrewTimersEachTest();

const STORE_QUESTION = `<p>Two ways to store the meter readings.</p>
<fieldset data-inf-options-only><legend>Where readings live</legend>
<input type="radio" name="store" id="store-sqlite" value="sqlite" required><label for="store-sqlite">SQLite file</label>
<input type="radio" name="store" id="store-json" value="json" required><label for="store-json">JSON files</label>
</fieldset>`;

describe("a switch to another model", () => {
  it("keeps a crewmate's open card and the captain's unsent picks and words", async () => {
    const claude = { provider: CLAUDE_PROVIDER_ID, id: "claude-fable-5" };
    const codex = { provider: "openai-codex", id: "gpt-6.1-sol" };
    const crewmate = fakeCrewmate({ model: claude });
    const moved = fakeCrewmate({
      model: codex,
      sessionId: "s-moved",
      resume: { backend: "pi", sessionFile: "/tmp/s-moved.jsonl" },
    });
    const h = setup(crewmate, {
      routedModel: claude,
      crewmates: [moved],
      movePick: (shape) =>
        shape.override_model_id === "openai-codex/gpt-6.1-sol" ? codex : undefined,
    });
    const { taskId } = await h.supervisor.intake.commission({
      title: "Store the meter readings",
      intent: intentOf("store the meter readings"),
    });
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    await h.specs[0]?.onCard?.({
      id: "readings-store",
      title: "Pick the readings store",
      body: STORE_QUESTION,
      actions: [
        { id: "build", label: "Build it", default: true },
        { id: "not-now", label: "Not now", declines: true },
      ] as never,
    });
    await endTurn(crewmate, taskId, "The store question is up.");
    const card = h.supervisor.cards.snapshot().find((entry) => entry.taskId === taskId);
    expect(card?.title).toBe("Pick the readings store");
    const cardId = card?.id ?? "";

    // The captain picks JSON files and starts a reply, sending neither.
    const picked = { name: "store", values: ["json"], labels: ["JSON files"], changed: true };
    const words = "and keep a week of readings";
    expect(
      h.cardDrafts.change(cardId, {
        since: 0,
        ...(card?.lifecycleId ? { lifecycle: card.lifecycleId } : {}),
        answers: [picked],
        words,
      }),
    ).not.toHaveProperty("refused");

    // The first mate switches the task while its crewmate works, so the
    // switch waits for that turn to end.
    await h.supervisor.steer.steerCrewmate(taskId, "Carry on with the store.", "firstmate");
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(2));
    const asked = await h.supervisor.moves.requestMove(taskId, {
      by: "firstmate",
      model: "openai-codex/gpt-6.1-sol",
    });
    expect(asked.ok).toBe(true);
    await endTurn(crewmate, taskId);
    await vi.waitFor(() => expect(h.specs).toHaveLength(2));
    await tick();

    expect(h.tasks.get(taskId)?.model).toBe("openai-codex/gpt-6.1-sol");
    expect(h.tasks.timeline(taskId).map((event) => [event.actor, event.text])).toContainEqual([
      "firstmate",
      "your first mate switched it from claude-fable-5 to gpt-6.1-sol on Codex",
    ]);
    expect(h.supervisor.cards.snapshot().map((entry) => entry.id)).toContain(cardId);
    expect(h.supervisor.cards.shown(cardId)?.body).toBe(STORE_QUESTION);
    const draft = h.cardDrafts.read().find((entry) => entry.cardId === cardId);
    expect(draft?.answers).toEqual([picked]);
    expect(draft?.words).toBe(words);
  });
});

const LAYOUT_CARD = {
  id: "pricing-layout",
  title: "Pick a layout for the pricing table",
  body: "<p>The pricing table has three plans. Show them as columns or as stacked rows?</p>",
  actions: [
    { id: "columns", label: "Columns", default: true },
    { id: "rows", label: "Stacked rows" },
  ] as never,
};

// The ask: a line in a card's thread when its task's model changes, so the
// captain can tell when a model they waited for takes over its replies.
describe("the line a change of model writes in the task's card threads", () => {
  it("starts the thread of the task's card with one app line naming who switched it and the model replies now go to", async () => {
    const claude = { provider: CLAUDE_PROVIDER_ID, id: "claude-fable-5" };
    const codex = { provider: "openai-codex", id: "gpt-6.1-sol" };
    const crewmate = fakeCrewmate({ model: claude });
    const moved = fakeCrewmate({
      model: codex,
      sessionId: "s-moved",
      resume: { backend: "pi", sessionFile: "/tmp/s-moved.jsonl" },
    });
    const h = setup(crewmate, {
      routedModel: claude,
      crewmates: [moved],
      movePick: (shape) =>
        shape.override_model_id === "openai-codex/gpt-6.1-sol" ? codex : undefined,
    });
    const { taskId } = await h.supervisor.intake.commission({
      title: "Lay out the pricing table",
      intent: intentOf("lay out the pricing table"),
    });
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    await h.specs[0]?.onCard?.(LAYOUT_CARD);
    await endTurn(crewmate, taskId, "The layout question is up.");
    const cardId = h.supervisor.cards.snapshot().find((entry) => entry.taskId === taskId)?.id ?? "";
    expect(h.supervisor.cards.thread(cardId).messages).toEqual([]);

    const asked = await h.supervisor.moves.requestMove(taskId, {
      by: "captain",
      model: "openai-codex/gpt-6.1-sol",
    });
    expect(asked.ok).toBe(true);
    await vi.waitFor(() => expect(h.tasks.get(taskId)?.model).toBe("openai-codex/gpt-6.1-sol"));
    await tick();

    expect(
      h.supervisor.cards.thread(cardId).messages.map((message) => [message.who, message.text]),
    ).toEqual([
      [
        "host",
        "You switched it from claude-fable-5 to gpt-6.1-sol on Codex. Replies here now go to gpt-6.1-sol.",
      ],
    ]);
  });

  it("writes nothing when an account switch keeps the task on the same model", async () => {
    const opus = { provider: CLAUDE_PROVIDER_ID, id: "claude-opus-5-5" };
    const crewmate = fakeCrewmate({ model: opus });
    const h = setup(crewmate, {
      routedModel: opus,
      crewmates: [fakeCrewmate({ model: opus })],
      accounts: {
        selectForSpawn: () => "acct_max",
        reselectForResume: (_taskId, accountId) => ({
          ...(accountId ? { accountId } : {}),
          changed: false,
        }),
        labelOf: (accountId) => (accountId === "acct_pro" ? "alex+pro@example.com" : undefined),
      },
    });
    const { taskId, started } = await h.supervisor.intake.commission({
      title: "Lay out the pricing table",
      intent: intentOf("lay out the pricing table"),
    });
    await started;
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    await h.specs[0]?.onCard?.(LAYOUT_CARD);
    await endTurn(crewmate, taskId, "The layout question is up.");
    const cardId = h.supervisor.cards.snapshot().find((entry) => entry.taskId === taskId)?.id ?? "";

    const answer = await h.supervisor.moves.switchAccount(taskId, "acct_pro");
    expect(answer.ok).toBe(true);
    expect(h.tasks.get(taskId)).toMatchObject({
      accountId: "acct_pro",
      model: "anthropic-claude/claude-opus-5-5",
    });
    expect(h.supervisor.cards.thread(cardId).messages).toEqual([]);
  });

  // INF-1134's ask: a fallback writes "the same one app line in its thread that
  // every other change of model writes", and never twice in one thread.
  it("says in each open card's thread, and once beside the record, that Claude's safeguards moved the crewmate, and that it moved back", async () => {
    const opus = { provider: CLAUDE_PROVIDER_ID, id: "claude-opus-5-5" };
    const sonnet = { provider: CLAUDE_PROVIDER_ID, id: "claude-sonnet-5-5" };
    const crewmate = fakeCrewmate({ model: opus });
    const h = setup(crewmate, { routedModel: opus });
    const { taskId } = await h.supervisor.intake.commission({
      title: "Lay out the pricing table",
      intent: intentOf("lay out the pricing table"),
    });
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    await h.specs[0]?.onCard?.(LAYOUT_CARD);
    await h.specs[0]?.onCard?.({
      ...LAYOUT_CARD,
      id: "pricing-currency",
      title: "Pick the currency the plans show",
      body: "<p>Show the three plans in US dollars or in the reader's own currency?</p>",
      actions: [
        { id: "dollars", label: "US dollars", default: true },
        { id: "own", label: "Their own currency" },
      ] as never,
    });
    const threads = () =>
      Object.fromEntries(
        h.supervisor.cards
          .snapshot()
          .filter((card) => card.taskId === taskId)
          .map((card) => [
            card.title,
            h.supervisor.cards.thread(card.id).messages.map((line) => `${line.who}: ${line.text}`),
          ]),
      );
    const besideRecord = () =>
      readTaskThread(h.db, { taskId }).lines.map(
        (line) => `${line.message.who}: ${line.message.text}`,
      );

    crewmate.emit({ type: "model_served", model: opus });
    expect(threads()).toEqual({
      "Pick a layout for the pricing table": [],
      "Pick the currency the plans show": [],
    });

    crewmate.emit({
      type: "model_served",
      model: sonnet,
      fallback: { from: opus, category: "cyber" },
    });
    const moved =
      "host: Moved from claude-opus-5-5 to claude-sonnet-5-5 after claude-opus-5-5's safeguards stopped a reply. Replies here now go to claude-sonnet-5-5.";
    expect(threads()).toEqual({
      "Pick a layout for the pricing table": [moved],
      "Pick the currency the plans show": [moved],
    });
    expect(besideRecord()).toEqual([moved]);

    // The next session opens on the model the task was given again.
    crewmate.emit({ type: "model_served", model: opus });
    const back =
      "host: Moved from claude-sonnet-5-5 to claude-opus-5-5. Replies here now go to claude-opus-5-5.";
    expect(threads()).toEqual({
      "Pick a layout for the pricing table": [moved, back],
      "Pick the currency the plans show": [moved, back],
    });
    expect(besideRecord()).toEqual([back, moved]);
  });
});
