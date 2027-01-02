import type { DictationSettings } from "@shared/dictation";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

// While Settings, General waits for a new dictation key, a mouse button past
// the fifth that the main process hears (`inf:keyboard:mouse-button`) becomes
// what dictates, and the key button names it (docs/composer.md, "Voice").
test("Settings' dictation picker takes mouse button 6 and names it", async () => {
  await openSize();
  let saved: DictationSettings = { enabled: true, key: "AltRight" };
  const bridge = fakeBridge({
    ...freshHome(),
    "inf:settings:dictation:get": () => saved,
    "inf:settings:dictation:set": (choice) => {
      saved = choice;
      return saved;
    },
  });
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: m.shellTopBarSettings(), exact: true }));
  const button = page.getByRole("button", { name: m.settingsGeneralDictationKey(), exact: true });
  await expect.element(button).toBeEnabled();
  await userEvent.click(button);
  await expect.element(button).toHaveTextContent(m.settingsGeneralDictationPickingKey());

  bridge.push("inf:keyboard:mouse-button", { button: 6, down: true });
  await expect
    .poll(() => bridge.requests("inf:settings:dictation:set"))
    .toEqual([[{ enabled: true, key: "AltRight", mouseButton: 6 }]]);
  await expect
    .element(button)
    .toHaveTextContent(m.settingsGeneralDictationMouseButton({ number: "6" }));
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
