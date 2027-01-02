import type { AccountView } from "@shared/accounts";
import type { AuthNotice, AuthPromptView } from "@shared/providers";
import type { QuotaSnapshotView } from "@shared/quota";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { deferred } from "../helpers/deferred";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

type Use = ReturnType<typeof deferred<{ outcome: "used"; left: number }>>;

const REFUSED = "Codex stopped before it answered.";

/**
 * Codex accounts on this computer: one waits for its browser sign-in while a
 * saved reset on another starts, asks a sign-in of its own and ends. The first
 * keeps its link, its paste box and its Cancel until its own sign-in ends, and
 * its Cancel answers its own paste box. Each account that ended in words keeps
 * them under its own row: another's Cancel, start or refusal takes none away.
 */
test("a second Codex account's saved reset leaves the first account's sign-in under its row", async () => {
  await openSize();
  const bridge = fakeBridge(freshHome());
  const accounts: AccountView[] = ["Personal", "Work", "Spare"].map((label, i) => ({
    id: `acct_${i}`,
    providerId: "openai-codex",
    kind: "subscription_oauth",
    label,
    connected: true,
    enabled: true,
    pinned: false,
    createdAt: 1_700_000_000_000 + i,
  }));
  const now = Date.now();
  const snapshot: QuotaSnapshotView = {
    fetchedAt: now,
    generatedAt: new Date(now).toISOString(),
    providers: accounts.map(({ id }) => ({
      accountId: id,
      provider: "codex",
      label: "Codex",
      status: "ok",
      stale: false,
      windows: [{ id: "weekly", label: "weekly", percentRemaining: 0 }],
      savedResets: { available: 1 },
    })),
  };
  bridge.answer("inf:accounts:list", accounts);
  bridge.answer("inf:quota:opened", snapshot);
  bridge.answer("inf:quota:snapshot", snapshot);
  bridge.answer("inf:quota:refresh", snapshot);
  bridge.answer("inf:auth:prompt-reply", { ok: true });
  const uses: Use[] = accounts.map(() => deferred());
  const channel = "inf:accounts:use-saved-reset";
  bridge.answer(channel, (accountId) => (uses[Number(accountId.slice(-1))] as Use).promise);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  await expect.poll(() => document.querySelector('[data-account-row="acct_1"]')).not.toBeNull();

  const signInOf = (i: number): [AuthNotice, AuthPromptView] => [
    {
      providerId: "openai-codex",
      accountId: `acct_${i}`,
      kind: "auth_url",
      message: `Sign Codex in as ${accounts[i]?.label}.`,
      url: `https://auth.openai.com/oauth/authorize?state=${i}`,
    },
    {
      promptId: `paste_${i}`,
      providerId: "openai-codex",
      accountId: `acct_${i}`,
      kind: "manual_code",
      message: "Paste the address your browser ended on.",
    },
  ];
  // A run-out card's Use a saved reset lands on the account's row, as the menu's does.
  const startUse = async (i: number) => {
    useShellStore.setState({ pendingUseSavedReset: `acct_${i}` });
    await expect.poll(() => bridge.requests(channel).length).toBe(i + 1);
    const [notice, prompt] = signInOf(i);
    bridge.push("inf:auth:notice", notice);
    bridge.push("inf:auth:prompt", prompt);
  };
  const cancelOf = (i: number) =>
    [...(panelOf(i)?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent?.trim() === "Cancel",
    );
  /** What the account's row draws of its sign-in: the link, the paste box and a Cancel. */
  const stepOf = (i: number) => ({
    link: panelOf(i)?.querySelector("[data-sign-in-url]")?.textContent ?? null,
    pasteBox: Boolean(panelOf(i)?.querySelector("input")),
    cancel: cancelOf(i) !== undefined,
    refused: panelOf(i)?.textContent?.includes(REFUSED) ?? false,
  });
  const waiting = (i: number) => ({
    link: signInOf(i)[0].url,
    pasteBox: true,
    cancel: true,
    refused: false,
  });
  const refused = { link: null, pasteBox: false, cancel: false, refused: true };

  // Section: the first account's use signs Codex in and waits on its browser.
  await startUse(0);
  await expect.poll(() => stepOf(0)).toEqual(waiting(0));

  // Section: the second account's use asks a sign-in of its own, beside the first.
  await startUse(1);
  await expect.poll(() => stepOf(1)).toEqual(waiting(1));
  expect.soft(stepOf(0)).toEqual(waiting(0));

  // Section: the second account's use ends in words; only its own sign-in goes.
  uses[1]?.reject(new Error(REFUSED));
  await expect.poll(() => stepOf(1)).toEqual(refused);
  expect.soft(stepOf(0)).toEqual(waiting(0));

  // Section: a third account's use starts beside the first; the second's words stay.
  await startUse(2);
  await expect.poll(() => stepOf(2)).toEqual(waiting(2));
  expect.soft(stepOf(1)).toEqual(refused);

  // Section: the first account's Cancel answers its own paste box; the others' steps stay.
  await userEvent.click(cancelOf(0) as HTMLButtonElement);
  await expect.poll(() => bridge.requests("inf:auth:prompt-reply")).toEqual([["paste_0", null]]);
  expect.soft([stepOf(1), stepOf(2)]).toEqual([refused, waiting(2)]);

  // Section: the third account's use ends in words after that Cancel; both refusals stay.
  uses[2]?.reject(new Error(REFUSED));
  await expect.poll(() => stepOf(2)).toEqual(refused);
  expect.soft(stepOf(1)).toEqual(refused);

  // Section: the first account's use ends; its link goes and the others' words stay.
  uses[0]?.resolve({ outcome: "used", left: 0 });
  await expect.poll(() => stepOf(0).link).toBeNull();
  expect.soft([stepOf(1), stepOf(2)]).toEqual([refused, refused]);
});

/** The panel under an account's row, where its sign-in step and its refusals sit. */
function panelOf(i: number): Element | null {
  return document.querySelector(`[data-account-block="acct_${i}"] .fm-subs-panel`);
}
