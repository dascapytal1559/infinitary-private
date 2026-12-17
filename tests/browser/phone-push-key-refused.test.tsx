import * as m from "@shared/i18n/messages.generated";
import type { PhonePushKeyView } from "@shared/phonePushKey";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The bug fixed: Settings → General → Apple push key cleared the pasted
 * `.p8`, key ID and team ID as soon as Keep key was pressed, so a key the
 * computer refused, or one Secrets could not keep, had to be pasted again from
 * scratch, and the problem line it left stayed on the row after Remove key.
 * Now the dialog keeps what was typed until the key is kept, says why inside
 * the dialog, and Remove key clears a problem left on the row
 * (docs/phone-push.md, "Direct pushes").
 */

const KEY_ID = "7K3XQ2M9PL";
const TEAM_ID = "Y44V95NP6K";
const REFUSED = "Error invoking remote method 'inf:devices:push-key:set': Error: Secrets is locked";

/**
 * A `.p8`-shaped PEM of a fresh key on the named curve, as Apple's download
 * holds one, with its line breaks as spaces: Chromium pastes a file's lines
 * into a one-line field that way.
 */
async function p8Of(namedCurve: "P-256" | "P-384"): Promise<string> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve }, true, ["sign"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const body = btoa(String.fromCharCode(...der)).replace(/.{64}/g, "$& ");
  return `-----BEGIN PRIVATE KEY----- ${body} -----END PRIVATE KEY-----`;
}

const row = () => document.querySelector<HTMLElement>('[data-setting="phone-push-key"]');
const rowProblem = () => row()?.querySelector<HTMLElement>('[role="alert"]') ?? null;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const dialogProblem = () =>
  dialog()?.querySelector<HTMLElement>('[data-settings-error="phone-push-key"]') ?? null;
const field = (label: string) =>
  dialog()?.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`) ?? null;
const fields = () => [
  field(m.settingsPushKeyP8Label())?.value,
  field(m.settingsPushKeyIdLabel())?.value,
  field(m.settingsPushKeyTeamLabel())?.value,
];

async function fillKey(p8: string) {
  await userEvent.fill(page.getByLabelText(m.settingsPushKeyP8Label()), p8);
  await userEvent.fill(page.getByLabelText(m.settingsPushKeyIdLabel()), KEY_ID);
  await userEvent.fill(page.getByLabelText(m.settingsPushKeyTeamLabel()), TEAM_ID);
}

const press = (name: string) => userEvent.click(page.getByRole("button", { name, exact: true }));

test("a refused Apple push key keeps what was typed, and Remove key clears a left problem", async () => {
  const p384 = await p8Of("P-384");
  const p256 = await p8Of("P-256");
  const home = freshHome();
  const bridge = fakeBridge(home);
  let view: PhonePushKeyView = { available: true, kept: false };
  // Each Keep key press takes the next answer: Apple's curve check refusing the
  // key, Secrets failing to keep it, then a kept key, then a refusal again.
  const answers: (() => PhonePushKeyView)[] = [
    () => ({ ...view, refused: true }),
    () => {
      throw new Error(REFUSED);
    },
    () => {
      view = { available: true, kept: true };
      return view;
    },
    () => ({ ...view, refused: true }),
  ];
  bridge.answer("inf:devices:push-key", () => view);
  bridge.answer("inf:devices:push-key:set", () => {
    const next = answers.shift();
    if (!next) throw new Error("Keep key was pressed more often than the story answers");
    return next();
  });
  bridge.answer("inf:devices:push-key:remove", () => {
    view = { available: true, kept: false };
    return view;
  });
  await openSize();
  await openWindow(bridge);
  await press("Settings");
  await expect.poll(() => row()).not.toBeNull();

  // Section: a key the computer refuses stays in the dialog with the reason.
  await press(m.settingsPushKeySet());
  await fillKey(p384);
  await press(m.settingsPushKeySave());
  await expect.poll(() => dialogProblem()?.textContent).toBe(m.settingsPushKeyInvalid());
  expect(fields()).toEqual([p384, KEY_ID, TEAM_ID]);
  expect(bridge.requests("inf:devices:push-key:set")).toEqual([
    [{ p8: p384, keyId: KEY_ID, teamId: TEAM_ID }],
  ]);

  // Section: a key Secrets could not keep stays too, and Keep key sends it again unchanged.
  await press(m.settingsPushKeySave());
  await expect.poll(() => dialogProblem()?.textContent).toBe(m.settingsPushKeyNotKept());
  expect(fields()).toEqual([p384, KEY_ID, TEAM_ID]);
  expect(bridge.requests("inf:devices:push-key:set")[1]).toEqual([
    { p8: p384, keyId: KEY_ID, teamId: TEAM_ID },
  ]);

  // Section: a kept key closes the dialog with no problem, and the next one opens empty.
  await userEvent.fill(page.getByLabelText(m.settingsPushKeyP8Label()), p256);
  await press(m.settingsPushKeySave());
  await expect.poll(() => dialog()).toBeNull();
  await expect.poll(() => row()?.textContent).toContain(m.settingsPushKeyKept());
  expect(rowProblem()).toBeNull();
  await press(m.settingsPushKeySet());
  expect(fields()).toEqual(["", "", ""]);

  // Section: a refusal left on the row after Not now goes with Remove key.
  await fillKey(p384);
  await press(m.settingsPushKeySave());
  await expect.poll(() => dialogProblem()?.textContent).toBe(m.settingsPushKeyInvalid());
  await press(m.uiConsentNotNow());
  await expect.poll(() => rowProblem()?.textContent).toBe(m.settingsPushKeyInvalid());
  await press(m.settingsPushKeyRemove());
  await expect.poll(() => row()?.textContent).toContain(m.settingsPushKeyNone());
  expect(rowProblem()).toBeNull();
  expect(bridge.requests("inf:devices:push-key:remove")).toEqual([[]]);
});
