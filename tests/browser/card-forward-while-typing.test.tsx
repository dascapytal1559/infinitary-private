import { type Card, cardSchema } from "@shared/cards";
import type { TaskDetail } from "@shared/tasks";
import { expect, test } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { openTask } from "../../src/renderer/src/plugins/point/openTask";
import { fakeBridge } from "./bridge";
import { draftStandIn, freshHome, subscribed } from "./freshHome";
import { bodyDrawn, inCardBody, inShown, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

// Intent: INF-1605, a bug: a card already in front took the keyboard from its own field each time
// it was brought forward, and the rest of a sentence under way was lost. INF-1593 found two ways:
// a Tasks row that raises a put-off step's card asks for focus twice, and the failed required
// action journey filled the reply between the two; and the first mate's `card forward`, whose
// `open_card_shown` reached a person typing in the reply.
// Fixture: a step put off with Not now, whose card asks what the install printed.

const TASK_ID = "install-step";
const TITLE = "Install the new version on the Mac mini";
const PRINTED = "What it printed";
const TYPED = "error: Cannot";
const REST = " build fm-placer-0.1.0.drv";

const CARD: Card = cardSchema.parse({
  id: "card-fm-required-action-install-step",
  taskId: TASK_ID,
  author: "firstmate",
  priority: 40,
  title: TITLE,
  meta: "Waiting on you",
  body: `<p>The install stopped partway.</p><p><label><span id="printed-words">${PRINTED}</span> <textarea name="printed"></textarea></label></p>`,
  actions: [{ id: "installed", label: "I installed it", variant: "primary", default: true }],
  status: "ready",
  createdAt: Date.now(),
});

const step = (state: "deferred" | "ready"): TaskDetail => ({
  id: TASK_ID,
  key: "MIN-1",
  projectId: "mini",
  parentId: null,
  kind: "work",
  title: TITLE,
  goal: null,
  priority: 2,
  status: "open",
  activity: null,
  closedReason: null,
  startPolicy: "on-request",
  flags: { blocked: false, held: false, needsYou: true, ready: false },
  blockedBy: [],
  blocks: [],
  children: { total: 0, closed: 0 },
  assignee: null,
  model: null,
  modelLabel: null,
  tier: null,
  repo: null,
  delivery: null,
  outcomeSummary: null,
  waitingCardId: state === "ready" ? CARD.id : null,
  requiredAction: { cardId: CARD.id, state, result: "Waiting on you" },
  createdAt: Date.now(),
  updatedAt: Date.now(),
  startedAt: null,
  closedAt: null,
  intent: null,
  rigor: null,
  deliverable: null,
  basis: null,
  skippedPlanBecause: null,
  brief: "",
  outcome: null,
  cards: [],
  events: [],
  activityLog: [],
  plan: null,
  closing: null,
  problem: null,
  asks: [],
});

const replyField = () => inShown("[data-card-reply] textarea") as HTMLTextAreaElement;
const printed = () => inCardBody(TITLE, () => document.querySelector("textarea")?.value);
const focusAsks = () => useShellStore.getState().cardFocusRequest;

/** Returns once the card has decided on focus for a request made after `before`. */
async function broughtForward(before: number): Promise<void> {
  await expect.poll(focusAsks).toBeGreaterThan(before);
  await expect.poll(() => useShellStore.getState().cardFocusTarget).toBeNull();
}

test("typing in a card goes on when that card is brought forward again", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  bridge.answer("inf:cards:seen-update", { ok: true });
  bridge.answer("inf:cards:thread", (cardId) => ({ cardId, messages: [] }));
  bridge.answer("inf:cards:draft", draftStandIn([]).change);
  const forward = () => bridge.push("inf:event", { type: "open_card_shown", cardId: CARD.id });
  // The step's card comes up as its row's show-card runs, and the row then reads the step again.
  let raised = false;
  let answerRead = () => {};
  const readHeld = new Promise<void>((resolve) => {
    answerRead = resolve;
  });
  bridge.answer("inf:task:run", () => {
    raised = true;
    bridge.push("inf:cards", [CARD]);
    forward();
    return { ok: true };
  });
  bridge.answer("inf:tasks:detail", async () => {
    if (!raised) return step("deferred");
    await readHeld;
    return step("ready");
  });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => document.querySelector("[data-stage]")).not.toBeNull();

  // Section: the reply takes focus between the two requests of the row that raised the card.
  const row = openTask({ taskId: TASK_ID });
  await bodyDrawn(TITLE);
  await stageAtRest();
  await expect
    .poll(() => document.activeElement === document.querySelector(SHOWN_ENTRY))
    .toBe(true);
  // As the journey's fill does: focus with no press, which would keep the card from taking it.
  replyField().focus();
  const first = focusAsks();
  answerRead();
  await row;
  await broughtForward(first);
  await userEvent.keyboard(TYPED);
  await expect.poll(() => replyField().value).toBe(TYPED);

  // Section: the first mate brings the card forward while the person types in its reply.
  const second = focusAsks();
  forward();
  await broughtForward(second);
  await userEvent.keyboard(REST);
  await expect.poll(() => replyField().value).toBe(TYPED + REST);

  // Section: the same in a field of the card's body, whose frame holds the window's focus.
  await commands.clickWordsInFrame(`${TITLE} body`, "#printed-words", PRINTED);
  await userEvent.keyboard(TYPED);
  await expect.poll(printed).toBe(TYPED);
  const third = focusAsks();
  forward();
  await broughtForward(third);
  await userEvent.keyboard(REST);
  await expect.poll(printed).toBe(TYPED + REST);
});
