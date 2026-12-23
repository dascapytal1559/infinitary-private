import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import type { SecretsView } from "../../src/shared/secrets";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

// Intent: INF-605 - Kun's design pass on the fork's Touch ID rule put a
// per-computer switch, "Never accept this computer's password", in Settings
// → Secrets, and the captain asked for clearer wording: the row says, as it
// stands, whether uses there are approved from another device and that the
// Mac's password is never accepted, and the switch answers the keyboard.
test("Secrets management shows Never accept this Mac's password as it stands and turns it from the keyboard", async () => {
  await openSize();
  const home = freshHome();
  const view = (neverPassword: boolean): SecretsView => ({
    ...(home["inf:secrets:view"] as SecretsView),
    availability: "available",
    allows: "here",
    neverPassword,
  });
  const bridge = fakeBridge({
    ...home,
    "inf:secrets:shown": { shown: true },
    "inf:secrets:view": view(true),
    "inf:secrets:action": () => view(false),
  });
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: m.shellTopBarSettings(), exact: true }));
  await userEvent.click(page.getByRole("tab", { name: m.panelSettingsSecrets(), exact: true }));
  await userEvent.click(page.getByRole("button", { name: m.settingsSecretsManagement() }));

  const row = () => document.querySelector('[data-setting="never-password"]');
  const toggle = page.getByRole("switch", { name: m.settingsSecretsNeverPassword() });
  await expect.poll(() => row()?.textContent ?? "").toContain(m.settingsSecretsNeverPasswordOn());
  await expect.element(toggle).toHaveAttribute("aria-checked", "true");

  (toggle.element() as HTMLElement).focus();
  await userEvent.keyboard(" ");
  await expect
    .poll(() => bridge.requests("inf:secrets:action"))
    .toEqual([[{ kind: "never-password", on: false }]]);
  await expect.poll(() => row()?.textContent ?? "").toContain(m.settingsSecretsNeverPasswordOff());
  await expect.element(toggle).toHaveAttribute("aria-checked", "false");
});
