import type { Card } from "@shared/cards";
import { IN_BROWSER_ATTRIBUTE } from "@shared/platform";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hydratePreferences } from "./preferences";
import { shownEntry, stackOf } from "./stack";
import { useShellStore } from "./store";
import { card, DECIDE, resetShell } from "./storeTestKit";

beforeEach(resetShell);
afterEach(() => {
  vi.unstubAllGlobals();
  resetShell();
});

/** A paired browser's page at one side of the phone layout's width, and the turn that takes it to the other. */
function pairedPage(narrow: boolean): { turn: () => void } {
  let matches = narrow;
  const onWidth = new Set<() => void>();
  vi.stubGlobal("window", {
    matchMedia: () => ({
      get matches() {
        return matches;
      },
      addEventListener: (_: string, listener: () => void) => onWidth.add(listener),
      removeEventListener: (_: string, listener: () => void) => onWidth.delete(listener),
    }),
  });
  vi.stubGlobal("document", {
    documentElement: {
      getAttribute: () => null,
      hasAttribute: (name: string) => name === IN_BROWSER_ATTRIBUTE,
      setAttribute: () => {},
      style: { setProperty: () => {}, removeProperty: () => {} },
    },
    body: { dataset: {} },
    activeElement: null,
  });
  vi.stubGlobal("HTMLElement", class {});
  return {
    turn: () => {
      matches = !matches;
      for (const listener of onWidth) listener();
    },
  };
}

// docs/browser-door.md, "On a phone's screen": a paired browser draws Settings as its own page
// while it is narrow. docs/renderer.md, "Settings on the stage": a wide one draws it as a card.
it("turns a phone browser's Settings page into the card when the page is widened", async () => {
  const page = pairedPage(true);
  await hydratePreferences();
  useShellStore.getState().setView("settings");
  expect(useShellStore.getState().view).toBe("settings");

  page.turn();

  expect(useShellStore.getState().view).toBe("home");
  expect(shownEntry(useShellStore.getState())?.settings).toBeDefined();
});

// docs/renderer.md, "Do not disturb": the phone layout draws no moon, so a page that narrowed with it
// on kept holding cards back, and the message box's notices hidden, with nothing on the page saying so.
it("ends do not disturb as the page narrows, and shows the cards it held back", async () => {
  const ready = (id: string, title: string, overrides: Partial<Card> = {}) =>
    card({ id, status: "ready", title, actions: DECIDE, seen: true, ...overrides });
  const photos = ready("photos", "Choose how the travel page shows its photos");
  const recipes = ready("recipes", "The recipe search finds ingredients");
  const contract = ready("contract", "Sign the venue contract", {
    highCard: true,
    level: "high",
    seen: false,
  });
  const backup = ready("backup", "The nightly backup finished", { seen: false });
  const shell = () => useShellStore.getState();
  const stackIds = () => stackOf(shell()).map((entry) => entry.id);
  const page = pairedPage(false);
  await hydratePreferences();
  shell().applyCards([photos, recipes]);
  shell().focusCard("photos");
  shell().beginDoNotDisturb();
  shell().applyCards([contract, backup, photos, recipes]);
  expect(stackIds()).toEqual(["photos", "recipes"]);

  page.turn();

  expect(shell().doNotDisturb).toBeNull();
  expect(stackIds()).toEqual(["contract", "backup", "photos", "recipes"]);
  expect(shownEntry(shell())?.id).toBe("photos");

  page.turn();

  expect(shell().doNotDisturb).toBeNull();
});
