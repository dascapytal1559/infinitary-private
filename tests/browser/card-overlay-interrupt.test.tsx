import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { box, boxLocator, openOverlay, TITLES } from "./overlayMessage";
import { stageAtRest } from "./stack";

/**
 * Intent: the approved plan puts Interrupt on the card overlay's line of the
 * message sent there too, and none in its box (docs/composer.md,
 * "Interrupting your first mate"). Fixture: the overlay open over a home
 * whose first mate starts a turn, then a message sent from it. Failure: the
 * overlay never hears of the turn, draws a button in its box, or its cross or
 * ⌃C interrupts nothing.
 */

const interrupt = () =>
  document.querySelector<HTMLElement>("[data-overlay-message] [data-interrupt-firstmate]");

test("the card overlay interrupts the first mate's turn from its line and by ⌃C", async () => {
  const bridge = await openOverlay(TITLES, null);
  bridge.answer("inf:firstmate:interrupt", { outcome: "interrupted" });
  await expect.poll(() => box()?.disabled).toBe(false);
  await stageAtRest();
  expect(interrupt()).toBeNull();

  // Section: before a send no line shows, so the turn draws nothing in the box.
  bridge.push("inf:firstmate:turn", { turn: { id: "turn-1", offered: true } });
  await userEvent.click(boxLocator());
  await userEvent.keyboard("Check the backups{Enter}");
  await expect.poll(() => bridge.requests("inf:converse")).toHaveLength(1);
  expect(interrupt()).toBeNull();

  // Section: on the message's line, the cross shows as the round is pointed at and ends the turn.
  bridge.push("inf:events", [
    { type: "user_turn", text: "Check the backups", sentAt: Date.now() },
    { type: "firstmate_state", busy: true },
  ]);
  await expect.poll(interrupt).not.toBeNull();
  expect(interrupt()?.closest("[data-overlay-round]")).not.toBeNull();
  await userEvent.hover(document.querySelector("[data-overlay-round] .words") as HTMLElement);
  await expect.poll(() => getComputedStyle(interrupt() as HTMLElement).opacity).toBe("1");
  await userEvent.click(interrupt() as HTMLElement);
  await expect
    .poll(() => bridge.requests("inf:firstmate:interrupt"))
    .toEqual([[{ turnId: "turn-1" }]]);
  await expect.poll(() => document.activeElement).toBe(box());

  // Section: ⌃C in the box ends the next.
  bridge.push("inf:firstmate:turn", { turn: { id: "turn-2", offered: true } });
  await userEvent.click(boxLocator());
  await userEvent.keyboard("{Control>}c{/Control}");
  await expect
    .poll(() => bridge.requests("inf:firstmate:interrupt").at(-1))
    .toEqual([{ turnId: "turn-2" }]);
});
