import { IN_BROWSER_ATTRIBUTE } from "@shared/platform";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hydratePreferences } from "./preferences";
import { shownEntry } from "./stack";
import { useShellStore } from "./store";
import { resetShell } from "./storeTestKit";

beforeEach(resetShell);
afterEach(() => {
  vi.unstubAllGlobals();
  resetShell();
});

// docs/browser-door.md, "On a phone's screen": a paired browser draws Settings as its own page
// while it is narrow. docs/renderer.md, "Settings on the stage": a wide one draws it as a card.
it("turns a phone browser's Settings page into the card when the page is widened", async () => {
  let narrow = true;
  const onWidth = new Set<() => void>();
  vi.stubGlobal("window", {
    matchMedia: () => ({
      get matches() {
        return narrow;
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
  });
  await hydratePreferences();
  useShellStore.getState().setView("settings");
  expect(useShellStore.getState().view).toBe("settings");

  narrow = false;
  for (const listener of onWidth) listener();

  expect(useShellStore.getState().view).toBe("home");
  expect(shownEntry(useShellStore.getState())?.settings).toBeDefined();
});
