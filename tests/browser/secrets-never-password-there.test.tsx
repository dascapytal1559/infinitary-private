import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import type { SecretsView } from "../../src/shared/secrets";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

// Intent: INF-605's review - in a window on another computer the row names the
// first mate's Mac, since the switch there is that Mac's, never this computer's,
// and Space leaves it on, since turning it off needs Touch ID at that Mac.
test("Never accept the password names the first mate's Mac in another computer's window and stays on there", async () => {
  await openSize();
  const home = freshHome();
  const bridge = fakeBridge({
    ...home,
    "inf:secrets:shown": { shown: true },
    "inf:secrets:view": {
      ...(home["inf:secrets:view"] as SecretsView),
      availability: "available",
      allows: "here",
      neverPassword: true,
    },
  });
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  const here = useShellStore.getState().thisMac;
  useShellStore.setState({
    thisMac: {
      role: "view",
      // i18n-exempt: a test's stand-in computer name, never drawn for a person
      name: "Studio",
      address: "studio.local",
      joinedAt: 1_000,
      contact: "in-reach",
      readOnly: null,
      heardAt: 2_000,
      caughtUp: 0,
      homeSettings: true,
    },
  });
  await userEvent.click(page.getByRole("button", { name: m.shellTopBarSettings(), exact: true }));
  await userEvent.click(page.getByRole("tab", { name: m.panelSettingsSecrets(), exact: true }));
  await userEvent.click(page.getByRole("button", { name: m.settingsSecretsManagement() }));

  const row = () => document.querySelector('[data-setting="never-password"]');
  const toggle = page.getByRole("switch", { name: "Never accept the password on Studio" });
  await expect
    .poll(() => row()?.textContent ?? "")
    .toContain(
      "Secret uses on Studio are approved from your phone or another computer, or with Touch ID at Studio.",
    );
  await expect.element(toggle).toHaveAttribute("aria-checked", "true");
  await expect.element(toggle).toHaveAttribute("aria-disabled", "true");

  (toggle.element() as HTMLElement).focus();
  await userEvent.keyboard(" ");
  await expect.element(toggle).toHaveAttribute("aria-checked", "true");
  expect(bridge.requests("inf:secrets:action")).toEqual([]);
  useShellStore.setState({ thisMac: here });
});
