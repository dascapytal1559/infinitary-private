import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { shownEntry } from "../app/stack";
import { useShellStore } from "../app/store";
import { card, DECIDE, resetShell } from "../app/storeTestKit";
import { updateAdded } from "./AddedItemRow";

beforeEach(resetShell);
afterEach(() => {
  vi.unstubAllGlobals();
  resetShell();
});

// docs/personal-panels.md, "Updates and withdrawals": Update shows the card that asks. Settings
// is itself a card here, so one left behind it stayed out of sight (tests/e2e/listed-updates.spec.ts).
it("brings Update's card in front of Settings when the answer comes before the card", async () => {
  const waiting = card({ id: "clock-moved", status: "ready", actions: DECIDE, createdAt: 1 });
  const update = card({ id: "notes-update", status: "ready", actions: DECIDE, createdAt: 2 });
  const shell = useShellStore.getState();
  shell.applyCards([waiting]);
  shell.setView("settings");
  expect(shownEntry(useShellStore.getState())?.settings).toBeDefined();
  vi.stubGlobal("window", {
    infinitary: {
      settings: { updateAdded: async () => ({ went: "asking", card: update.id }) },
      cards: { list: async () => [waiting, update] },
    },
  });

  await updateAdded("standup-notes");

  expect(shownEntry(useShellStore.getState())?.id).toBe(update.id);
});

// The same promise when the read is overtaken. A joined window hears pushes and answers in no
// kept order (docs/connection.md), so a push sent before the card was raised can land mid-read.
it("brings Update's card forward when an older push lands while the cards are read", async () => {
  const waiting = card({ id: "clock-moved", status: "ready", actions: DECIDE, createdAt: 1 });
  const update = card({ id: "notes-update", status: "ready", actions: DECIDE, createdAt: 2 });
  const shell = useShellStore.getState();
  shell.applyCards([waiting]);
  shell.setView("settings");
  let olderPush: (() => void) | undefined = () => shell.applyCards([waiting]);
  vi.stubGlobal("window", {
    infinitary: {
      settings: { updateAdded: async () => ({ went: "asking", card: update.id }) },
      cards: {
        list: async () => {
          olderPush?.();
          olderPush = undefined;
          return [waiting, update];
        },
      },
    },
  });

  await updateAdded("standup-notes");

  expect(shownEntry(useShellStore.getState())?.id).toBe(update.id);
});
