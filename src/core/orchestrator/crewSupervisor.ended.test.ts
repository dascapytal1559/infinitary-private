/**
 * A card its crewmate ends after the captain has seen it stays on the
 * stack, ended, until the captain closes it (INF-3071, the captain: "instead
 * of 'physically' dismissing the card straight away, we should consider
 * instead showing a message in the card thread saying the card was ended by
 * the agent and can be safely closed"). The case replays INF-3020's card:
 * the captain asked under a plan card for a planning crewmate, its crewmate
 * answered that this was the first mate's to start and ended the card in
 * the same turn, so the answer left the screen with the card. The record
 * still ends the card at once; only the stack the views draw keeps it.
 */

import { DECLINE_ACTION_ID } from "@shared/cardLeave";
import {
  type Card,
  MERGE_CLOSES_WORDS,
  withAnythingElse,
  withMergeClosesLine,
} from "@shared/cards";
import { ENDED_CLOSE_LABEL, endedLineOf } from "@shared/endedCard";
import { describe, expect, it, vi } from "vitest";
import {
  endTurn,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  reboot,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import {
  decodeContext,
  setup as firstmate,
  toolsOf,
} from "../../../tests/helpers/firstmateHarness";
import { firstmateSeat } from "../../../tests/helpers/firstmateTools";
import { threadEndedCard } from "./captainWakes";
import type { CrewmateSpec } from "./crewSession";
import { ENDED_STAYS, EndedCards } from "./endedCards";

/** A card store that keeps no ended card and no put-off. */
const noEndedRows = {
  markEnded: () => {},
  listEnded: () => [],
  moveEnded: () => {},
  putOffOf: () => undefined,
  cardsWithThread: () => new Set<string>(),
};

fakeCrewTimersEachTest();

const TITLE = "Plan: how a program starts its crewmates";
const REASON = "Your words went to the first mate, who starts planning crewmates.";

const PLAN = {
  id: "program-starts-plan",
  title: TITLE,
  body: "<p>I recommend a program start each crewmate through the first mate, so every start is on the record.</p>",
  asking: true,
  actions: [
    { id: "approve", label: "Approve and build", default: true },
    { id: "defer", label: "Save and defer", follows: "Its author takes it from here." },
  ],
};

/** The crewmate's plan card on the stage, with any `also` cards of the same turn. */
async function planUp(also: readonly Parameters<NonNullable<CrewmateSpec["onCard"]>>[0][] = []) {
  const crewmate = fakeCrewmate();
  const h = setup(crewmate);
  const { taskId } = await h.supervisor.intake.commission({
    title: "Plan how a program starts its crewmates",
    intent: intentOf("plan how a program starts its crewmates"),
  });
  await tick();
  const spec = h.specs[0];
  if (!spec?.onCard || !spec.onCloseCard || !spec.onReply) throw new Error("no crewmate doors");
  await spec.onCard(PLAN);
  for (const card of also) await spec.onCard(card);
  // The card reaches the stage when its crewmate's turn ends.
  await endTurn(crewmate, taskId, "I put up the plan card.");
  const card = h.supervisor.cards.snapshot().find((entry) => entry.taskId === taskId);
  if (!card?.offerId) throw new Error("the plan card did not go up");
  return { ...h, crewmate, spec, taskId, card };
}

/** What the window was last pushed. */
function pushed(h: Awaited<ReturnType<typeof planUp>>) {
  h.supervisor.cards.flushBroadcast();
  return h.cards();
}

describe("a card its author ends after the captain saw it (INF-3071)", () => {
  it("stays on the views' stack, ended with its reason and one Close, while the record closes it", async () => {
    const h = await planUp();
    h.supervisor.cards.seen(h.card.id, h.card.offerId as string);
    h.supervisor.cardActions.replyToCard(h.card.id, "start a planning crewmate for this");
    h.spec.onReply?.({
      cardId: h.card.id,
      text: "That is your first mate's job; I passed your words on.",
    });

    const answer = await h.spec.onCloseCard?.({ cardId: h.card.id, reason: REASON });

    // The crewmate hears that the captain still sees it, with its reason.
    expect(answer).toContain(ENDED_STAYS);
    // The record closed it: every reader in the crew reads it as gone.
    expect(h.supervisor.cards.snapshot().some((entry) => entry.id === h.card.id)).toBe(false);
    expect(h.supervisor.cards.past(h.card.id)?.ending.how).toBe("author-withdrawal");
    const ended = pushed(h).find((entry) => entry.id === h.card.id);
    expect(ended).toMatchObject({
      title: TITLE,
      actions: [],
      noteDone: { label: ENDED_CLOSE_LABEL, closesTask: false },
      corner: { label: ENDED_CLOSE_LABEL },
      ended: { by: "crewmate", reason: REASON, ...endedLineOf("crewmate", REASON) },
      hasThread: true,
    });
    expect(h.supervisor.cards.thread(h.card.id).messages.map((m) => m.who)).toEqual([
      "captain",
      "crewmate",
    ]);

    // The captain's reply under it still reaches the crewmate.
    expect(() => h.supervisor.cardActions.replyToCard(h.card.id, "thanks, close it")).not.toThrow();

    // Close takes it off the stack and tells nobody: the past card is the withdrawal.
    const before = h.ledgerFacts.length;
    h.supervisor.pressNote(h.card.id);
    await tick();
    expect(pushed(h).some((entry) => entry.id === h.card.id)).toBe(false);
    expect(h.ledgerFacts.length).toBe(before);
    expect(h.supervisor.cards.past(h.card.id)?.ending.how).toBe("author-withdrawal");
  });

  // INF-10198 finding 3, which the captain chose to build: a crewmate told
  // nothing about the end tried to answer on the card itself and was refused.
  it("tells its crewmate the card has ended, and takes its answer to the captain's reply", async () => {
    const h = await planUp();
    h.supervisor.cards.seen(h.card.id, h.card.offerId as string);
    await h.spec.onCloseCard?.({ cardId: h.card.id, reason: REASON });
    const prompts = h.crewmate.promptCalls.length;

    h.supervisor.cardActions.replyToCard(h.card.id, "who starts it, then?");
    await vi.waitFor(() => expect(h.crewmate.promptCalls.length).toBeGreaterThan(prompts));
    const asked = h.supervisor.cards
      .thread(h.card.id)
      .messages.filter((m) => m.who === "captain")
      .at(-1);
    if (!asked) throw new Error("the reply was not recorded");
    expect(h.crewmate.promptCalls.at(-1)).toContain(threadEndedCard(asked.id));

    h.spec.onReply?.({
      cardId: h.card.id,
      text: "Your first mate starts it; I passed your words on.",
      answersMessage: asked.id,
    });
    expect(h.supervisor.cards.thread(h.card.id).messages.at(-1)).toMatchObject({
      who: "crewmate",
      answersMessage: asked.id,
    });
  });

  // INF-4439's review: an ended card's Close is the note's own button, so the
  // words left in its field ride it; they reach the author as the reply the
  // field sends, and are never erased unsent.
  it("sends the words left in its field as its reply when the captain presses Close", async () => {
    const h = await planUp();
    h.supervisor.cards.seen(h.card.id, h.card.offerId as string);
    await h.spec.onCloseCard?.({ cardId: h.card.id, reason: REASON });
    const words = "Start the planning crewmate after the release";

    h.supervisor.pressNote(h.card.id, undefined, { answers: withAnythingElse([], words) });
    await tick();

    expect(pushed(h).some((entry) => entry.id === h.card.id)).toBe(false);
    expect(
      h.supervisor.cards
        .thread(h.card.id)
        .messages.filter((m) => m.who === "captain")
        .map((m) => m.text),
    ).toEqual([words]);
    // A press whose card is already gone keeps the words rather than drop them.
    expect(() =>
      h.supervisor.pressNote(h.card.id, undefined, { answers: withAnythingElse([], words) }),
    ).toThrow();
  });

  // Outside issue #364: a reply under an ended card goes to its author as
  // under an open card (docs/card-authoring.md), so the author's answer
  // naming the captain's message lands as that answer, not as a refusal.
  it("takes its crewmate's answer naming the captain's reply sent from its field", async () => {
    const h = await planUp();
    h.supervisor.cards.seen(h.card.id, h.card.offerId as string);
    await h.spec.onCloseCard?.({ cardId: h.card.id, reason: REASON });
    h.supervisor.cardActions.replyToCard(h.card.id, "who starts it, then?");
    const asked = h.supervisor.cards.thread(h.card.id).messages.at(-1)?.id;
    expect(h.supervisor.cards.owed(h.card.id)).toBe("author");

    const receipt = await h.spec.onReply?.({
      cardId: h.card.id,
      text: "Your first mate starts it.",
      answersMessage: asked,
    });

    expect(receipt).toContain(`It answers the captain's message ${asked}.`);
    // The ended card is on the captain's stack, so the receipt never says they cannot see the line (INF-15559's review).
    expect(receipt).not.toContain("The captain cannot see your line");
    expect(h.supervisor.cards.thread(h.card.id).messages.at(-1)).toMatchObject({
      who: "crewmate",
      text: "Your first mate starts it.",
      answersMessage: asked,
    });
    expect(h.supervisor.cards.owed(h.card.id)).toBe("closed");
    expect(pushed(h).find((entry) => entry.id === h.card.id)?.ended).toBeDefined();
  });

  it("leaves at once when the captain never saw it", async () => {
    const h = await planUp();
    const answer = await h.spec.onCloseCard?.({ cardId: h.card.id, reason: REASON });
    expect(answer).not.toContain(ENDED_STAYS);
    expect(pushed(h).some((entry) => entry.id === h.card.id)).toBe(false);
  });

  it("is open again, and the minus puts it aside, when its crewmate puts it back up under the same id", async () => {
    const h = await planUp();
    h.supervisor.cards.seen(h.card.id, h.card.offerId as string);
    await h.spec.onCloseCard?.({ cardId: h.card.id, reason: REASON });
    await h.spec.onCard?.(PLAN);
    await endTurn(h.crewmate, h.taskId, "I put the plan card back up.");

    h.supervisor.close(h.card.id);
    expect(h.supervisor.cards.shown(h.card.id)?.minimized).toBe(true);
    const back = pushed(h).find((entry) => entry.id === h.card.id);
    expect(back?.ended).toBeUndefined();
    // Open again, it takes the app's Decline like any open decision (INF-3108).
    expect(back?.actions.map((action) => action.id).sort()).toEqual(
      [DECLINE_ACTION_ID, "approve", "defer"].sort(),
    );
  });

  it("comes back ended after a restart, and the minus closes it", async () => {
    const h = await planUp();
    h.supervisor.cards.seen(h.card.id, h.card.offerId as string);
    await h.spec.onCloseCard?.({ cardId: h.card.id, reason: REASON });
    h.supervisor.disposeAll();

    const fresh = reboot({ paths: h.paths, db: h.db, workspace: h.workspace }, vi.fn());
    const restored = fresh.cards.ended.stack().find((entry) => entry.id === h.card.id);
    expect(restored?.ended).toMatchObject(endedLineOf("crewmate", REASON));
    expect(restored?.actions).toEqual([]);
    expect(fresh.cards.snapshot().some((entry) => entry.id === h.card.id)).toBe(false);

    fresh.close(h.card.id);
    expect(fresh.cards.ended.stack().some((entry) => entry.id === h.card.id)).toBe(false);
    fresh.disposeAll();
    const again = reboot({ paths: h.paths, db: h.db, workspace: h.workspace }, vi.fn());
    expect(again.cards.ended.stack().some((entry) => entry.id === h.card.id)).toBe(false);
    again.disposeAll();
  });

  it("stays when the first mate ends its own card you saw, naming your first mate", async () => {
    const { tools, supervisor } = await firstmateSeat();
    const tool = (name: string) => {
      const found = tools.find((candidate) => candidate.name === name);
      if (!found) throw new Error(`the first mate has no ${name}`);
      return found;
    };
    const reason = "The crewmate on this task answered it under its own card.";
    await tool("emit_card").run({
      id: "meter-plan",
      title: "The meter reads kWh",
      body: "<p>The meter reads kilowatt-hours.</p>",
      actions: [
        {
          id: "build",
          label: "Approve and build",
          follows: "Its author takes it from here.",
          default: true,
        },
        { id: "defer", label: "Save and defer", follows: "Its author takes it from here." },
      ],
    } as never);
    const card = supervisor.cards.shown("card-fm-meter-plan");
    if (!card?.offerId) throw new Error("the first mate's card did not go up");
    supervisor.cards.seen(card.id, card.offerId);

    const { text } = await tool("close_card").run({ card_id: card.id, reason } as never);

    expect(text).toContain(ENDED_STAYS);
    expect(supervisor.cards.snapshot().some((entry) => entry.id === card.id)).toBe(false);
    expect(supervisor.cards.ended.stack().find((entry) => entry.id === card.id)).toMatchObject({
      actions: [],
      noteDone: { label: ENDED_CLOSE_LABEL },
      ended: { by: "firstmate", reason, ...endedLineOf("firstmate", reason) },
    });
    supervisor.pressNote(card.id);
    expect(supervisor.cards.ended.stack().some((entry) => entry.id === card.id)).toBe(false);
  });

  // The proof read of INF-3071: an ended merge card kept "Merging closes this
  // task" under its facts, though nothing on it merges any more.
  it("draws an ended merge card without the line saying what its merge would do", () => {
    const facts = '<div class="inf-facts" data-facts><div data-fact="project">meterlab</div></div>';
    const merges = [
      { id: "merge", label: "Merge", default: true, effect: { kind: "merge", after: "close" } },
    ] as Card["actions"];
    const why = "<h3>Why</h3><p>The meter read early.</p>";
    const card = (id: string, strip: string | undefined): Card => ({
      id,
      taskId: "meter-fix",
      author: "crewmate",
      priority: 30,
      title: `The meter fix ${id}`,
      meta: "crewmate",
      body: `${why}${withMergeClosesLine(strip, merges)}`,
      actions: merges,
      status: "ready",
      createdAt: 1,
      seen: true,
    });
    const ended = new EndedCards(noEndedRows, { snapshot: () => [], scheduleBroadcast: () => {} });
    for (const [id, strip] of [
      ["with-facts", facts],
      ["line-only", undefined],
    ] as const) {
      const shown = card(id, strip);
      expect(shown.body).toContain(MERGE_CLOSES_WORDS.closes);
      ended.hold(id, ended.end({ shown }, { by: "crewmate", reason: "Merged by hand." }, 2));
    }
    const drawn = Object.fromEntries(ended.stack().map((entry) => [entry.id, entry.body]));
    expect(drawn["with-facts"]).toBe(`${why}${facts}`);
    expect(drawn["line-only"]).toBe(why);
  });
  // INF-7986's plan moves a plan card's steps for the captain into its body;
  // an ended plan asks nothing, so it no longer lists them, as before the move.
  it("draws an ended plan card without its steps for the captain", () => {
    const plan = "<p>Add the sign-in in two parts.</p>";
    const folds = "<details><summary>Spec</summary><p>Each part follows the pattern.</p></details>";
    const steps =
      '<section class="inf-plan-steps" data-inf-plan-steps><p class="inf-plan-steps-k">Steps only you can do</p><ul><li><strong>Ask Google to verify the app</strong></li></ul></section>';
    const ended = new EndedCards(noEndedRows, { snapshot: () => [], scheduleBroadcast: () => {} });
    const shown: Card = {
      id: "plan",
      taskId: "gemini-plan",
      author: "crewmate",
      priority: 30,
      title: "Plan: add the Gemini sign-in",
      meta: "crewmate",
      body: `${plan}${steps}${folds}`,
      actions: [
        {
          id: "build",
          label: "Approve and build",
          follows: "Its author takes it from here.",
          default: true,
        },
      ],
      status: "ready",
      createdAt: 1,
      seen: true,
    };
    ended.hold(
      "plan",
      ended.end({ shown }, { by: "crewmate", reason: "Replaced by a new plan." }, 2),
    );
    expect(ended.stack().find((entry) => entry.id === "plan")?.body).toBe(`${plan}${folds}`);
  });
  // INF-16716: "the crewmate never reads it": the author's own story is on the stack the views
  // draw and in no snapshot a reader in the crew is given.
  it("draws what only the views show on the stack, and leaves the snapshot without it", () => {
    const open = { id: "merge", taskId: "footer", body: "<p>Ours</p>", createdAt: 1 } as Card;
    const snapshot = [open];
    const ended = new EndedCards(noEndedRows, {
      snapshot: () => snapshot,
      scheduleBroadcast: () => {},
      drawn: (card) => ({ ...card, body: `${card.body}<details>Theirs</details>` }),
    });
    expect(ended.stack()[0]?.body).toBe("<p>Ours</p><details>Theirs</details>");
    expect(snapshot[0]?.body).toBe("<p>Ours</p>");
  });
});

const FOLDED = [1, 2, 3, 4, 5, 6].map((n) => `summary-${n}`);

function note(id: string) {
  return { id, title: `Research ${id}`, body: `<p>Findings of ${id}.</p>`, actions: [] };
}

/** The crewmate's plan card and notes on the stage, each seen. */
async function cardsUp(ids: readonly string[]) {
  const h = await planUp(ids.map(note));
  const opened = (id: string) => {
    const found = h.supervisor.cards
      .snapshot()
      .find((entry) => entry.id === id || entry.id.endsWith(`-${id}`));
    if (!found?.offerId) throw new Error(`no card ${id} on the stage`);
    return found;
  };
  const cards = new Map([PLAN.id, ...ids].map((id) => [id, opened(id)]));
  for (const card of cards.values()) h.supervisor.cards.seen(card.id, card.offerId as string);
  const cardOf = (id: string) => cards.get(id) as Card;
  return { ...h, cardOf };
}

/** What the captain typed under a card, as its message number. */
function says(h: Awaited<ReturnType<typeof planUp>>, cardId: string, words: string): number {
  h.supervisor.cardActions.replyToCard(cardId, words);
  const sent = h.supervisor.cards.thread(cardId).messages.at(-1);
  if (sent?.who !== "captain") throw new Error("the reply was not recorded");
  return sent.id;
}

// The captain's ask ("can infinitary close ended card for me?"), and the
// approved plan "folded cards close themselves" (INF-985): a card its author
// folds into another because the captain asked leaves their stack by itself.
// PERS-86's case: the captain asked under one card for the summaries to be
// folded, and each of the six ended cards then needed its own Close.
describe("a card its author folds into another at the captain's ask (INF-985)", () => {
  it("leaves the stack, unless the captain's reply or unsent pick is on it, or the close is unmarked", async () => {
    const h = await cardsUp([...FOLDED, "replied", "picked", "recommended", "plain"]);
    const id = (name: string) => h.cardOf(name).id;
    const asked = says(h, id(PLAN.id), "fold the summaries into one card");
    says(h, id("replied"), "what does this one mean?");
    const answers = [{ name: "keep", values: ["yes"], changed: true }];
    h.cardDrafts.change(id("picked"), {
      since: 0,
      lifecycle: h.cardOf("picked").lifecycleId,
      answers,
    });
    // Recommend defaults' own pick, which the captain never touched.
    h.cardDrafts.prefill(id("recommended"), h.cardOf("recommended").lifecycleId, [
      { name: "keep", values: ["yes"], changed: false },
    ]);
    // The receiving card is new this turn, so it is held until the turn ends.
    await h.spec.onCard?.(note("all-summaries"));
    const into = h.supervisor.cards.snapshot().find((entry) => entry.id.endsWith("all-summaries"));
    if (!into) throw new Error("no receiving card");
    const mark = { foldedInto: into.id, answersMessage: asked };
    const close = (name: string, marked = true) =>
      h.spec.onCloseCard?.({ cardId: id(name), reason: "Folded.", ...(marked ? mark : {}) });

    for (const name of [...FOLDED, "recommended"]) await close(name);
    const stayed = [await close("replied"), await close("picked")];
    await close("plain", false);

    const drawn = pushed(h);
    const ended = drawn.filter((entry) => entry.ended).map((entry) => entry.id);
    expect(ended.sort()).toEqual([id("picked"), id("plain"), id("replied")].sort());
    for (const name of [...FOLDED, "recommended"])
      expect(drawn.some((entry) => entry.id === id(name))).toBe(false);
    for (const answer of stayed) expect(answer).toContain("Naming their message did not remove it");
    // The record reads as any withdrawal does, and a restart brings none back.
    expect(h.supervisor.cards.past(id("summary-1"))?.ending.how).toBe("author-withdrawal");
    h.supervisor.disposeAll();
    const again = reboot({ paths: h.paths, db: h.db, workspace: h.workspace }, vi.fn());
    expect(again.cards.ended.stack().some((entry) => entry.id === id("summary-1"))).toBe(false);
    again.disposeAll();
  });

  it("refuses folded_into alone, a wrong card and a wrong message, and keeps the card open", async () => {
    const h = await cardsUp(["aside", "summary-1"]);
    const plan = h.cardOf(PLAN.id).id;
    const older = says(h, plan, "read this before the next card opens");
    await vi.advanceTimersByTimeAsync(1_000);
    await h.spec.onCard?.(note("late"));
    await endTurn(h.crewmate, h.taskId, "I put up one more note.");
    const late = h.supervisor.cards.snapshot().find((entry) => entry.id.endsWith("late"));
    if (!late) throw new Error("no late card");
    const asked = says(h, plan, "fold the summaries into the plan");
    const authorLine = h.spec.onReply?.({
      cardId: plan,
      text: "Folding them now.",
      answersMessage: asked,
    });
    await authorLine;
    const own = h.supervisor.cards.thread(plan).messages.at(-1)?.id as number;
    h.supervisor.cards.setMinimized(h.cardOf("aside").id, true);

    const refused = async (cardId: string, mark: object) => {
      await expect(async () => h.spec.onCloseCard?.({ cardId, ...mark })).rejects.toThrow(
        /close without folded_into, answers_message and ask_id/,
      );
      expect(h.supervisor.cards.snapshot().some((entry) => entry.id === cardId)).toBe(true);
    };
    const folded = h.cardOf("summary-1").id;
    await refused(folded, { foldedInto: plan });
    await refused(folded, { foldedInto: folded, answersMessage: asked });
    await refused(folded, { foldedInto: "no-such-card", answersMessage: asked });
    await refused(folded, { foldedInto: h.cardOf("aside").id, answersMessage: asked });
    await refused(folded, { foldedInto: plan, answersMessage: asked + 1_000 });
    await refused(folded, { foldedInto: plan, answersMessage: own });
    await refused(late.id, { foldedInto: plan, answersMessage: older });
  });

  it("leaves when the first mate folds its own card, naming its own tool's fields", async () => {
    const { tools, supervisor } = await firstmateSeat();
    const tool = (name: string) => {
      const found = tools.find((candidate) => candidate.name === name);
      if (!found) throw new Error(`the first mate has no ${name}`);
      return found;
    };
    for (const id of ["holds", "folded"]) await tool("emit_card").run(note(id) as never);
    for (const id of ["card-fm-holds", "card-fm-folded"])
      supervisor.cards.seen(id, supervisor.cards.shown(id)?.offerId as string);
    // Written straight to the thread: this seat has no first mate to wake.
    supervisor.cards.addMessage("card-fm-holds", "captain", "fold the other note into this one");
    const asked = supervisor.cards.thread("card-fm-holds").messages.at(-1)?.id;

    await tool("close_card").run({
      card_id: "card-fm-folded",
      folded_into: "card-fm-holds",
      answers_message: asked,
    } as never);

    expect(supervisor.cards.ended.stack().map((entry) => entry.id)).toEqual(["card-fm-holds"]);
  });
});

// The captain: "Plan it for cards I ask to remove", and the approved plan "plan
// cards you ask to remove leaving by themselves" (INF-1055): a card leaves by
// itself when they asked for it to go, under a card or in the main message box,
// and an older reply of theirs that was answered does not hold it.
describe("a card the captain asks to remove (INF-1055)", () => {
  const RULES = [1, 2, 3, 4, 5].map((n) => `rule-${n}`);

  /** A main-box message, a moment after what came before it. */
  async function types(h: Awaited<ReturnType<typeof cardsUp>>, id: string, words: string) {
    await vi.advanceTimersByTimeAsync(1_000);
    h.tasks.capture.openAsk({ id, text: words });
  }

  /** The first mate's steer passing those messages on to the crewmate. */
  async function passes(h: Awaited<ReturnType<typeof cardsUp>>, askIds: string[], words: string) {
    for (const id of askIds)
      h.tasks.capture.attachAsk(id, h.taskId, "tool:steer_crewmate", undefined, false, true);
    await h.supervisor.steer.steerCrewmate(h.taskId, words, "firstmate", {
      response: { mode: "guidance-only" },
      asks: askIds,
    });
    await tick();
  }

  function close(h: Awaited<ReturnType<typeof cardsUp>>, name: string, mark: object = {}) {
    return h.spec.onCloseCard?.({ cardId: h.cardOf(name).id, reason: "Removed.", ...mark });
  }

  const stackOf = (h: Awaited<ReturnType<typeof cardsUp>>, name: string) =>
    pushed(h).find((entry) => entry.id === h.cardOf(name).id);

  it("leaves on a main-box message a steer passed on, whose id only the crewmate reads", async () => {
    const h = await cardsUp([...RULES, "sixth"]);
    await types(h, "c342e638", "Remove individual cards.");
    await passes(h, ["c342e638"], "Close the five rule cards.");

    for (const name of RULES)
      expect(await close(h, name, { askId: "c342e638" })).toContain("It left their screen");
    await close(h, "sixth");

    for (const name of RULES) expect(stackOf(h, name)).toBeUndefined();
    expect(stackOf(h, "sixth")?.ended).toBeDefined();
    expect(h.crewmate.promptCalls.join("\n")).toContain(
      "The captain's message behind this: c342e638.",
    );
    const steered = h.tasks.timeline(h.taskId).filter((event) => event.kind === "steered");
    expect(steered.map((event) => event.text)).toContain("Close the five rule cards.");
    for (const event of steered) expect(event.text).not.toContain("c342e638");
  });

  it("leaves on an ask typed on it or on a sibling card, with no folded_into", async () => {
    const h = await cardsUp(["own", "sibling"]);
    const own = says(h, h.cardOf("own").id, "remove this card");
    const elsewhere = says(h, h.cardOf(PLAN.id).id, "and remove the sibling note");

    await close(h, "own", { answersMessage: own });
    await close(h, "sibling", { answersMessage: elsewhere });

    expect(stackOf(h, "own")).toBeUndefined();
    expect(stackOf(h, "sibling")).toBeUndefined();
  });

  // An explicit close supersedes earlier questions even when the author has not replied yet.
  it("stays on a later reply but leaves past older replies, answered or not", async () => {
    const h = await cardsUp(["answered", "unanswered", "later"]);
    const answered = says(h, h.cardOf("answered").id, "what does this one mean?");
    await h.spec.onReply?.({
      cardId: h.cardOf("answered").id,
      text: "It is the meter's unit.",
      answersMessage: answered,
    });
    says(h, h.cardOf("unanswered").id, "what does this one mean?");
    await types(h, "a1", "Remove these three.");
    await passes(h, ["a1"], "Close the three notes.");
    await vi.advanceTimersByTimeAsync(1_000);
    says(h, h.cardOf("later").id, "wait, keep this one");

    for (const name of ["answered", "unanswered", "later"]) await close(h, name, { askId: "a1" });

    expect(stackOf(h, "answered")).toBeUndefined();
    expect(stackOf(h, "unanswered")).toBeUndefined();
    expect(stackOf(h, "later")?.ended).toBeDefined();
  });

  it("names the ended card in view as a hint and takes a main-box close through the first mate's tool", async () => {
    const h = firstmate();
    const id = h.supervisor.addFirstmateCard(note("meter"));
    const offer = h.supervisor.cards.get(id)?.offerId;
    if (!offer) throw new Error("Missing meter note");
    h.supervisor.cards.seen(id, offer);
    h.supervisor.closeCard(id, { kind: "firstmate" }, "The meter was replaced");
    await h.agent.converse({ text: "Close this card.", visibleCardId: id });
    const hint = decodeContext(h.session.prompts[0] ?? "").visible_card_hint;
    expect(hint).toContain(`card ${id} (ended)`);
    const tool = toolsOf(h.specs).get("close_card");
    if (!tool) throw new Error("Missing close tool");
    await tool.execute("close", { card_id: id, ask_id: h.tasks.capture.latestAskId() });
    expect(h.supervisor.cards.ended.stack()).toEqual([]);
  });

  it("dismisses only the requested ended card on a relayed ask and preserves its original ending", async () => {
    const h = await cardsUp(["meter", "backup"]);
    await close(h, "meter");
    await close(h, "backup");
    const id = h.cardOf("meter").id;
    const ending = h.cardStore.resolutionOf(id);
    expect(await close(h, "meter")).toContain("stays on their screen");
    await types(h, "remove-meter", "Close the meter note.");
    await expect(async () => close(h, "meter", { askId: "remove-meter" })).rejects.toThrow(
      /passed to your task/,
    );
    await passes(h, ["remove-meter"], "Close the meter note.");
    await close(h, "meter", { askId: "remove-meter" });
    expect(stackOf(h, "meter")).toBeUndefined();
    expect(h.cardStore.resolutionOf(id)).toEqual(ending);
    expect(h.cardStore.listEnded().map(({ card }) => card.id)).toEqual([h.cardOf("backup").id]);
  });

  it("lets the first mate dismiss a crewmate's ended card by its thread reply but not withdraw its open offer", async () => {
    const h = await cardsUp(["meter"]);
    const id = h.cardOf("meter").id;
    const line = says(h, id, "Close this card.");
    const dismiss = () =>
      h.supervisor.closeCard(id, { kind: "firstmate" }, undefined, { answersMessage: line });
    expect(dismiss).toThrow(/not yours to close/);
    await close(h, "meter");
    expect(stackOf(h, "meter")?.ended).toBeDefined();
    dismiss();
    expect(stackOf(h, "meter")).toBeUndefined();
  });

  it("checks the task and later words again when a crewmate closes an ended card by reply", async () => {
    const h = await cardsUp(["meter"]);
    const id = h.cardOf("meter").id;
    await close(h, "meter");
    const line = says(h, id, "Close this card.");
    expect(() =>
      h.supervisor.closeCard(id, { kind: "crewmate", taskId: "other" }, undefined, {
        answersMessage: line,
      }),
    ).toThrow(/not emitted by this task/);
    const newest = says(h, id, "Actually, close just this one.");
    await close(h, "meter", { answersMessage: line });
    expect(stackOf(h, "meter")?.ended).toBeDefined();
    await close(h, "meter", { answersMessage: newest });
    expect(stackOf(h, "meter")).toBeUndefined();
  });

  it("accepts the crewmate's own tab citation for open and ended cards only after the captain writes there", async () => {
    const h = await cardsUp(["meter", "backup"]);
    await close(h, "backup");
    const mark = { askId: "crewmate-tab" };
    await expect(async () => close(h, "meter", mark)).rejects.toThrow(/ask_id/);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await h.supervisor.steer.steerFromCrewmateTab(h.taskId, "Close both notes.")).toEqual({
      ok: true,
    });
    await tick();
    expect(() =>
      h.supervisor.closeCard(h.cardOf("backup").id, { kind: "firstmate" }, undefined, mark),
    ).toThrow(/ask_id/);
    await close(h, "meter", mark);
    await close(h, "backup", mark);
    expect(stackOf(h, "meter")).toBeUndefined();
    expect(stackOf(h, "backup")).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    await h.spec.onCard?.(note("report"));
    await endTurn(h.crewmate, h.taskId, "I put up the report.");
    const late = h.supervisor.cards.snapshot().find((entry) => entry.id.endsWith("-report"));
    if (!late) throw new Error("Missing later report");
    await expect(async () => h.spec.onCloseCard?.({ cardId: late.id, ...mark })).rejects.toThrow(
      /ask_id/,
    );
  });

  it("refuses an ask not passed to the task, taken back, older than the card or doubled", async () => {
    const h = await cardsUp(["kept"]);
    await types(h, "older", "Remove the notes.");
    await passes(h, ["older"], "Close the notes.");
    await vi.advanceTimersByTimeAsync(1_000);
    await h.spec.onCard?.(note("late"));
    await endTurn(h.crewmate, h.taskId, "I put up one more note.");
    const late = h.supervisor.cards.snapshot().find((entry) => entry.id.endsWith("late"));
    if (!late) throw new Error("no late card");
    await types(h, "unpassed", "Remove the note.");
    await types(h, "refused", "Remove the note.");
    h.tasks.capture.attachAsk("refused", h.taskId, "tool:steer_crewmate", undefined, false, true);
    await types(h, "taken", "Remove the note.");
    await passes(h, ["taken"], "Close the note.");
    h.tasks.capture.takeBack("taken");
    await types(h, "good", "Remove the note.");
    await passes(h, ["good"], "Close the note.");
    const reply = says(h, h.cardOf("kept").id, "remove this note");

    const refused = async (cardId: string, mark: object) => {
      await expect(async () => h.spec.onCloseCard?.({ cardId, ...mark })).rejects.toThrow(
        /close without folded_into, answers_message and ask_id/,
      );
      expect(h.supervisor.cards.snapshot().some((entry) => entry.id === cardId)).toBe(true);
    };
    const kept = h.cardOf("kept").id;
    for (const askId of ["unpassed", "refused", "taken", "no-such-message"])
      await refused(kept, { askId });
    await refused(late.id, { askId: "older" });
    await refused(kept, { askId: "good", answersMessage: reply });
  });

  it("leaves when the first mate names a message one of its turns has read", async () => {
    const { tools, supervisor, tasks } = await firstmateSeat();
    const tool = (name: string) => {
      const found = tools.find((candidate) => candidate.name === name);
      if (!found) throw new Error(`the first mate has no ${name}`);
      return found;
    };
    await tool("emit_card").run(note("meter") as never);
    const id = "card-fm-meter";
    supervisor.cards.seen(id, supervisor.cards.shown(id)?.offerId as string);
    await vi.advanceTimersByTimeAsync(1_000);
    tasks.capture.openAsk({ id: "drop-it", text: "remove the meter note" });
    const close = () => tool("close_card").run({ card_id: id, ask_id: "drop-it" } as never);

    await expect(close()).rejects.toThrow(/read by one of your turns/);
    tasks.capture.closeAsk("drop-it", "closed");
    await close();

    expect(supervisor.cards.ended.stack().some((entry) => entry.id === id)).toBe(false);
  });
});
