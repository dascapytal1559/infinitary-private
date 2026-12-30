import type { FirstmateTurnView } from "@shared/firstmateTurn";
import type { LastTurn } from "@shared/lastTurn";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { openSize, openWindow } from "./window";

/**
 * Intent: "we should put it up where first mate is chatting", shown on "hover
 * over it", "maybe it's like a cross button", with the approved plan's picks:
 * a cross after the line's words and none in the message box; and, from the
 * first ask, the message waits marked Interrupted with Try again beside it
 * (docs/composer.md, "Interrupting your first mate"). Fixture: the turn as
 * the first mate's computer tells it, from its start to its interrupt.
 * Failure: a control left in the box, one the pointer or Tab never reaches or
 * that moves the words, a press that opens the conversation, names another
 * turn or loses the draft, or a line that stays.
 */

const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const interrupt = () => find("[data-interrupt-firstmate]");
const words = () => find('[data-last-turn-bubble="firstmate"]');
const seen = () => getComputedStyle(interrupt() as HTMLElement).opacity;
const inTheBox = () =>
  find("[data-voice-input-text]")?.parentElement?.querySelector("[data-interrupt-firstmate]") ??
  null;
const quiet = () => find("[data-firstmate-quiet]");
const box = (element: Element | null) => {
  if (!element) throw new Error("Nothing is drawn there");
  return element.getBoundingClientRect();
};
const DRAFT = "Then check the release notes";

test("the message box interrupts the turn the first mate runs, keeps the draft, and offers the message again", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  const sentAt = Date.now() - 200_000;
  let reply: LastTurn["reply"] = null;
  // The message as the core keeps it, for the strip's line and for its page of the conversation.
  const lastTurn = (): LastTurn => ({
    askId: "ask-1",
    sentAt,
    you: "Check the release branch",
    reply,
    previous: null,
  });
  bridge.answer("inf:conversation:thread", () => ({
    rounds: [{ kind: "message", id: "ask-1", at: sentAt, you: "Check the release branch", reply }],
    more: false,
  }));
  bridge.answer("inf:call:shown", { shown: true });
  bridge.answer("inf:conversation:last-turn", lastTurn);
  bridge.answer("inf:conversation:state", { busy: true });
  bridge.answer("inf:firstmate:interrupt", { outcome: "interrupted" });
  bridge.answer("inf:firstmate:try-again", { outcome: "trying" });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  await expect.poll(() => find("[data-call-start]")).not.toBeNull();
  const field = messageBox() as HTMLTextAreaElement;
  const tell = (turn: FirstmateTurnView | null) => bridge.push("inf:firstmate:turn", { turn });

  // Section: a home too old to name its turn, and a turn too young to offer, draw no button.
  expect(interrupt()).toBeNull();
  tell({ id: "turn-1", offered: false });
  await new Promise(requestAnimationFrame);
  expect(interrupt()).toBeNull();

  // Section: offered, it stands after the line's words, unseen, and moves neither them nor the hint.
  bridge.answer("inf:conversation:state", { busy: true, turn: { id: "turn-1", offered: true } });
  bridge.push("inf:event", { type: "firstmate_state", busy: true });
  await expect.poll(() => words()?.textContent).toBe("Working…");
  const before = { words: box(words()), hint: field.placeholder };
  tell({ id: "turn-1", offered: true });
  await expect.poll(interrupt).not.toBeNull();
  expect(box(interrupt()).left - box(words()).right).toBe(8);
  expect([box(interrupt()).width, box(interrupt()).height]).toEqual([20, 20]);
  expect(box(words())).toEqual(before.words);
  expect(field.placeholder).toBe(before.hint);
  expect(inTheBox()).toBeNull();
  expect(seen()).toBe("0");
  expect(interrupt()?.getAttribute("aria-label")).toBe("Interrupt your first mate");
  expect(interrupt()?.getAttribute("aria-keyshortcuts")).toBe("Control+C");

  // Section: resting on the round shows it, and leaving hides it.
  await userEvent.hover(words() as HTMLElement);
  await expect.poll(seen).toBe("1");
  await userEvent.hover(field);
  await expect.poll(seen).toBe("0");

  // Section: Tab reaches it from the box, past Add files, and shows it.
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard("{Shift>}{Tab}{Tab}{/Shift}");
  expect(document.activeElement).toBe(interrupt());
  await expect.poll(seen).toBe("1");

  // Section: a draft, a long one's foot row included, draws none in the box.
  await userEvent.fill(messageBoxLocator(), `${DRAFT}\nand the migration\nand the docs`);
  await expect.poll(() => find("[data-voice-input-foot]")).not.toBeNull();
  expect(inTheBox()).toBeNull();
  await userEvent.fill(messageBoxLocator(), DRAFT);

  // Section: a press on it interrupts the turn shown and does nothing else.
  await userEvent.hover(words() as HTMLElement);
  await expect.poll(seen).toBe("1");
  await userEvent.click(interrupt() as HTMLElement);
  await expect
    .poll(() => bridge.requests("inf:firstmate:interrupt"))
    .toEqual([[{ turnId: "turn-1" }]]);
  await expect.poll(() => document.activeElement).toBe(field);
  expect(field.value).toBe(DRAFT);
  expect(find("[data-conversation-rounds]")).toBeNull();

  // Section: after three quiet minutes a line says so, and its Interrupt is the same press.
  tell({ id: "turn-1", offered: true, quietMinutes: 3 });
  await expect
    .poll(() => quiet()?.textContent)
    .toContain("Your first mate has said nothing for 3 minutes.");
  await userEvent.click(
    page.elementLocator(quiet() as HTMLElement).getByRole("button", { name: "Interrupt" }),
  );
  await expect
    .poll(() => bridge.requests("inf:firstmate:interrupt"))
    .toEqual([[{ turnId: "turn-1" }], [{ turnId: "turn-1" }]]);
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe(DRAFT);

  // Section: while it ends, the line and the cross go and the strip says so.
  tell({ id: "turn-1", offered: true, stopping: true });
  await expect.poll(interrupt).toBeNull();
  await expect.poll(quiet).toBeNull();
  await expect.poll(() => words()?.textContent).toContain("Interrupting…");
  await userEvent.keyboard("{Control>}c{/Control}");
  expect(bridge.requests("inf:firstmate:interrupt")).toHaveLength(2);

  // Section: once over, the message says Interrupted, and Try again puts it back.
  reply = { text: "Interrupted", interrupted: true };
  bridge.answer("inf:conversation:state", { busy: false, turn: null });
  tell(null);
  bridge.push("inf:event", { type: "firstmate_state", busy: false });
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  await useShellStore.getState().loadLastTurn();
  await expect.poll(interrupt).toBeNull();
  await expect.poll(() => find("[data-try-again]")?.textContent).toBe("Try again");

  // Section: pressed in another window, Try again leaves this one as the message's new turn starts.
  reply = null;
  tell({ id: "turn-1-again", offered: true });
  await expect.poll(() => find("[data-try-again]")).toBeNull();
  reply = { text: "Interrupted", interrupted: true };
  tell(null);
  await useShellStore.getState().loadTriedAgain();
  await expect.poll(() => find("[data-try-again]")?.textContent).toBe("Try again");
  await userEvent.click(page.getByRole("button", { name: "Try again", exact: true }));
  await expect
    .poll(() => bridge.requests("inf:firstmate:try-again"))
    .toEqual([[{ askId: "ask-1" }]]);

  // Section: ⌃C in the message box interrupts the next turn, the draft still there.
  tell({ id: "turn-2", offered: true });
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard("{Control>}c{/Control}");
  await expect
    .poll(() => bridge.requests("inf:firstmate:interrupt").at(-1))
    .toEqual([{ turnId: "turn-2" }]);
  expect(field.value).toBe(DRAFT);
});
