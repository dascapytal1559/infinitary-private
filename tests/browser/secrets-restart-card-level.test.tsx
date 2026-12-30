import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { RestartLock } from "../../src/shared/channels/secrets";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

// The captain's plan for one level on every card: a card with something to press reads Decision, else
// Note, and only what waits on them is High. This card is the window's own, so it follows its controls.
test("a locked restart is a High decision while it can be answered here, else a plain note", async () => {
  await openSize();
  const home = freshHome();
  const computer = "Build server";
  const lock = { id: crypto.randomUUID(), computer, takesPassword: true };
  const bridge = fakeBridge({ ...home, "inf:secrets:shown": { shown: true, restartLock: lock } });
  await openWindow(bridge);
  const card = page.getByRole("region", { name: m.secretsRestartTitle({ computer }), exact: true });
  const reads = async (change: Partial<RestartLock>) => {
    // A new id is another start: the answered one leaves nothing behind.
    const next = { ...lock, id: crypto.randomUUID(), ...change };
    bridge.answer("inf:secrets:shown", { shown: true, restartLock: next });
    bridge.push("inf:secrets:changed", {});
    await stageAtRest();
  };
  const asks = async () => {
    await expect.element(card.getByText(m.uiCardKindDecision(), { exact: true })).toBeVisible();
    await expect.element(card.getByRole("img", { name: m.uiTaskPriorityHigh() })).toBeVisible();
  };
  const tells = async (words: string) => {
    await expect.element(card).toHaveTextContent(words);
    await expect.element(card.getByText(m.uiCardKindNote(), { exact: true })).toBeVisible();
    await expect.element(card.getByRole("img")).not.toBeInTheDocument();
    await expect.element(card.getByRole("textbox")).not.toBeInTheDocument();
  };
  await stageAtRest();
  await asks();
  await reads({ takesPassword: false });
  await tells(m.secretsRestartThere({ computer }));
  await reads({ seal: "recover" });
  await asks();
  await reads({ seal: "no-copy" });
  await tells(m.secretsSealNoCopy());
  await reads({ seal: "unavailable" });
  await tells(m.secretsSealUnavailable());

  await reads({ seal: "unavailable", setup: { kind: "tss", user: "builder" } });
  await asks();
  await userEvent.click(card.getByRole("button", { name: m.cardRequiredActionTerminalIRanIt() }));
  await tells(m.secretsSealRestart({ computer }));
});
