import { expect, test } from "vitest";
import { useShellStore } from "../../src/renderer/src/app/store";
import { card, resetShell } from "../../src/renderer/src/app/storeTestKit";
import { CARD_OVERLAY_ATTRIBUTE } from "../../src/shared/cardOverlay";

/**
 * INF-1156: an ended card now leaves at once, so it can leave while the person
 * types in it, and a key pressed as it goes must not act on the next card. The
 * card overlay lands lost focus on the next card whole, where a typed letter
 * runs that card's command, so focus goes to the message box first.
 */
test("a card leaving the overlay under the person's typing sends focus to the message box", () => {
  const leaving = card({ id: "leaving", status: "ready", priority: 20 });
  const next = card({ id: "next", status: "ready" });
  resetShell();
  useShellStore.getState().applyCards([leaving, next]);
  document.documentElement.setAttribute(CARD_OVERLAY_ATTRIBUTE, "");
  const region = document.createElement("div");
  region.setAttribute("data-window-region", "card");
  const field = document.createElement("textarea");
  region.append(field);
  const message = document.createElement("textarea");
  message.name = "task-prompt";
  document.body.append(region, message);
  try {
    field.focus();
    useShellStore.getState().applyCards([next]);
    expect(document.activeElement).toBe(message);
  } finally {
    region.remove();
    message.remove();
    document.documentElement.removeAttribute(CARD_OVERLAY_ATTRIBUTE);
  }
});
