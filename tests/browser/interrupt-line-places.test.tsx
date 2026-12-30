import type { ConversationRound } from "@shared/conversation";
import type { FirstmateTurnView } from "@shared/firstmateTurn";
import type { LastTurn } from "@shared/lastTurn";
import { expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { drawnTurn, sharedTurns, turnOf, words } from "./callTurnLine";
import { freshHome, subscribed } from "./freshHome";
import { messageBox } from "./prompt";
import { openSize, openWindow } from "./window";

/**
 * Intent: the approved plan puts the cross on every line the first mate works
 * on, a reply a crewmate's report stands beside, a card round, the
 * conversation's line and words just spoken on a call included, and keeps it in reach of a finger
 * (docs/composer.md, "Interrupting your first mate"). Fixture: a message of
 * this minute with its reply, whose revert icon stands over the cross, while
 * the first mate works on a crewmate's report. Failure: no cross or two, one
 * that moves a long reply's words, a reply lost to an interrupt, or a touch
 * target under 44 px or over the revert icon or the message box.
 */

const YOU = "Check the release branch";
const REPLY = "The release branch is ready. Nothing waits on you.";
const LONG = `${REPLY}\n\nThe notes are written, and this longer line shows where the words of a whole reply end in the conversation, well past its first line.`;

const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const crosses = () => [...document.querySelectorAll<HTMLElement>("[data-interrupt-firstmate]")];
const line = () => find('[data-last-turn-bubble="firstmate"]')?.textContent;
const box = (element: Element | null | undefined) => {
  if (!element) throw new Error("Nothing is drawn there");
  return element.getBoundingClientRect();
};
const middle = (element: Element | null | undefined) => {
  const { left, right, top, bottom } = box(element);
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
};
const NO_POINTER = "(hover: none)";
/**
 * The rules for a screen with no pointer. Chromium's touch emulation leaves a
 * Linux page at hover: none once it is turned off, for every later file in
 * the page, so the rules themselves are turned on instead.
 */
const noPointerRules = () =>
  [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .filter(
      (rule): rule is CSSMediaRule =>
        rule instanceof CSSMediaRule &&
        rule.conditionText === NO_POINTER &&
        rule.cssText.includes(".interrupt-control"),
    );
const under = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("button");

test("the cross stands on a reply's line, a card round and the conversation, and a finger reaches it", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  const sentAt = Date.now() - 1000;
  let answer = REPLY;
  let choice: ConversationRound[] = [];
  bridge.answer("inf:conversation:thread", () => ({
    rounds: [
      ...choice,
      { kind: "message", id: "ask-1", at: sentAt, you: YOU, reply: { text: answer } },
    ],
    more: false,
  }));
  bridge.answer(
    "inf:conversation:last-turn",
    (): LastTurn => ({ askId: "ask-1", sentAt, you: YOU, reply: { text: answer }, previous: null }),
  );
  bridge.answer("inf:conversation:state", { busy: true, turn: { id: "turn-1", offered: false } });
  bridge.answer("inf:call:shown", { shown: true });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  await expect.poll(line).toBe(REPLY);
  await expect.poll(() => find("[data-last-turn-mark][data-working]")).not.toBeNull();
  const tell = (turn: FirstmateTurnView | null) => bridge.push("inf:firstmate:turn", { turn });
  const { useShellStore } = await import("../../src/renderer/src/app/store");

  // Section: with no pointer to rest, the cross always shows, under a 44 px target.
  const touch = noPointerRules();
  expect(touch).not.toEqual([]);
  for (const rule of touch) rule.media.mediaText = "all";
  tell({ id: "turn-1", offered: true });
  await expect.poll(() => crosses().length).toBe(1);
  const cross = crosses()[0] as HTMLElement;
  expect(getComputedStyle(cross).opacity).toBe("1");
  const target = getComputedStyle(cross, "::after");
  expect([target.width, target.height]).toEqual(["44px", "44px"]);
  // A round rises 6 px as it comes, so the box is under its target until it stands.
  await expect.poll(() => under(middle(cross).x, box(cross).bottom + 9)).toBe(cross);
  const at = middle(cross);
  // The box starts where the target ends, and the revert icon over it keeps its press.
  expect(under(at.x, box(cross).bottom + 11)).not.toBe(cross);
  const revert = find("[data-last-turn-revert]") as HTMLElement;
  revert.focus();
  const icon = middle(revert);
  expect(Math.abs(icon.x - at.x)).toBeLessThan(22);
  expect(under(icon.x, icon.y)).toBe(revert);
  expect(under(icon.x, box(revert).bottom - 1)).toBe(revert);
  for (const rule of touch) rule.media.mediaText = NO_POINTER;

  // Section: reduced motion shows it at once.
  const motion = (value: string) =>
    cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  await motion("reduce");
  await expect.poll(() => getComputedStyle(cross).transitionDuration).toBe("0s");
  await motion("");

  // Section: the line says Interrupting… in the reply's place, and the reply comes back as the turn ends.
  tell({ id: "turn-1", offered: true, stopping: true });
  await expect.poll(line).toBe("Interrupting…");
  expect(crosses()).toEqual([]);
  tell(null);
  await expect.poll(line).toBe(REPLY);

  // Section: a card round's row holds the mark and the cross, at the row's own height.
  choice = [
    {
      kind: "choice",
      id: "choice-1",
      at: sentAt + 500,
      label: "Approve",
      card: { id: "card-1", title: "Release plan", presentation: "decision", taskKey: "INF-12" },
    },
  ];
  await useShellStore.getState().loadStripPage();
  tell({ id: "turn-2", offered: true });
  await expect.poll(() => find("[data-card-round] [data-interrupt-firstmate]")).not.toBeNull();
  expect(crosses()).toHaveLength(1);
  const round = find("[data-card-round]");
  expect(box(round).height).toBe(22);
  expect(middle(crosses()[0]).y).toBe(middle(round).y);
  tell({ id: "turn-2", offered: true, stopping: true });
  await expect.poll(() => find("[data-last-turn-card-working]")?.textContent).toBe("Interrupting…");

  // Section: the conversation holds one, past the words of a long reply, which it never re-wraps.
  choice = [];
  answer = LONG;
  tell(null);
  await useShellStore.getState().loadLastTurn();
  useShellStore.getState().openConversation({});
  const said = () => find("[data-conversation-round] [data-state='reply']");
  await expect.poll(() => said()?.textContent).toBe(LONG);
  const alone = box(said());
  tell({ id: "turn-3", offered: true });
  await expect.poll(() => crosses().length).toBe(1);
  const inConversation = crosses()[0] as HTMLElement;
  expect(inConversation.closest("[data-conversation-round]")).not.toBeNull();
  expect([box(said()).width, box(said()).height]).toEqual([alone.width, alone.height]);
  expect(box(inConversation).left).toBeGreaterThanOrEqual(alone.right);
  await userEvent.hover(said() as HTMLElement);
  await expect.poll(() => getComputedStyle(inConversation).opacity).toBe("1");
  bridge.answer("inf:firstmate:interrupt", { outcome: "interrupted" });
  await userEvent.click(page.elementLocator(inConversation));
  await expect
    .poll(() => bridge.requests("inf:firstmate:interrupt"))
    .toEqual([[{ turnId: "turn-3" }]]);
  tell({ id: "turn-3", offered: true, stopping: true });
  await expect
    .poll(() => find("[data-conversation-round]")?.textContent)
    .toContain("Interrupting…");
  expect(said()?.textContent).toBe(LONG);

  // Section: words spoken on a call, at work before the record holds them, take the one cross.
  tell({ id: "turn-4", offered: true });
  bridge.push(
    "inf:call:shared",
    sharedTurns(drawnTurn(turnOf({ words: [words("And the notes?")], working: true }), "", sentAt)),
  );
  const spokenRound = () => find("[data-conversation-round]:last-child");
  await expect.poll(() => spokenRound()?.textContent).toContain("And the notes?");
  await expect.poll(() => spokenRound()?.querySelector("[data-interrupt-firstmate]")).toBeTruthy();
  expect(crosses()).toHaveLength(1);
});
