import type { AccountView } from "@shared/accounts";
import { formatDate } from "@shared/i18n/format";
import type { QuotaSnapshotView } from "@shared/quota";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { intelligencePage } from "../../src/renderer/src/settings/phonePages";
import { deferred } from "../helpers/deferred";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

// Intelligence's approved saved reset flow: inspecting a bank, even through the menu,
// must not start Codex. The only use is the deliberate press inside the panel.
test("review and cancel by keyboard, then confirm once even when ChatGPT says not yet", async () => {
  await openSize();
  const bridge = fakeBridge(freshHome());
  const accounts: AccountView[] = ["Personal", "Work", "Studio", "Travel", "Previous"].map(
    (label, i) => ({
      id: `acct_${i}`,
      providerId: "openai-codex",
      kind: "subscription_oauth",
      label,
      connected: true,
      enabled: true,
      pinned: false,
      createdAt: 1_700_000_000_000 + i,
    }),
  );
  const now = Date.now();
  const first = new Date(2027, 0, 14, 15, 10).getTime();
  const last = new Date(2027, 0, 28, 9).getTime();
  const details = [first, last].map((expiresAtMs) => ({ type: "codex_rate_limits", expiresAtMs }));
  const banks = [
    { available: 2, applicable: 0, details },
    { available: 1, details: details.slice(1) },
    { available: 0 },
    undefined,
    { available: 1, details: details.slice(0, 1) },
  ];
  const snapshot: QuotaSnapshotView = {
    fetchedAt: now,
    generatedAt: new Date(now).toISOString(),
    providers: accounts.map(({ id }, i) => ({
      accountId: id,
      provider: "codex",
      label: "Codex",
      status: i === 4 ? "auth_required" : "ok",
      stale: i === 4,
      windows: [{ id: "weekly", label: "weekly", percentRemaining: 12 }],
      ...(banks[i] ? { savedResets: banks[i] } : {}),
    })),
  };
  bridge.answer("inf:accounts:list", accounts);
  bridge.answer("inf:quota:opened", snapshot);
  bridge.answer("inf:quota:snapshot", snapshot);
  bridge.answer("inf:quota:refresh", snapshot);
  const channel = "inf:accounts:use-saved-reset";
  const answer = deferred<{ outcome: "used"; left: number }>();
  bridge.answer(channel, () => answer.promise);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  const short = (time: number) => formatDate(time, { month: "short", day: "numeric" });
  const text = `2 saved resets\u2003first expires ${short(first)}`;
  const one = `1 saved reset\u2003expires ${short(last)}`;
  const line = page.getByRole("button", { name: text });
  await expect.element(page.getByText(/2 saved resets/)).toBeVisible();
  expect(line.query()).not.toBeNull();
  await expect.element(page.getByRole("button", { name: one })).toBeVisible();
  const phone = intelligencePage({
    accounts,
    snapshot,
    providers: [],
    devices: [],
    firstmateAccount: null,
    home: "Home",
    now,
  });
  const rows = phone.groups[0]?.rows ?? [];
  expect(rows.filter((row) => row.id !== "acct_4").map((row) => row.state?.text)).toEqual([
    text,
    one,
    undefined,
    undefined,
  ]);
  const menu = (i: number) =>
    page.elementLocator(
      document.querySelector(`[data-account-row="acct_${i}"] .fm-subs-menu button`) as HTMLElement,
    );
  const entry = page.getByRole("menuitem", { name: /Use a saved reset/ });
  await userEvent.click(menu(2));
  await expect.element(entry).toHaveAttribute("aria-disabled", "true");
  await expect.element(entry).toHaveTextContent("None held now");
  await userEvent.keyboard("{Escape}");
  // A sign-in refusal can retain the old reading. Neither surface should advertise it.
  const signedOut = rows.find((row) => row.id === "acct_4");
  expect(signedOut?.state?.text).toBeTruthy();
  expect.soft(signedOut?.state?.text).not.toContain("saved reset");
  expect.soft(document.querySelector('[data-account-row="acct_4"] [data-saved-resets]')).toBeNull();
  for (const i of [3, 4]) {
    await userEvent.click(menu(i));
    await expect.element(page.getByRole("menu")).toBeVisible();
    expect.soft(entry.query()).toBeNull();
    await userEvent.keyboard("{Escape}");
  }
  await userEvent.click(menu(0));
  await expect.element(entry).toBeVisible();
  for (let n = 0; n < 15 && document.activeElement !== entry.element(); n++)
    await userEvent.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(entry.element());
  await userEvent.keyboard("{Enter}");
  const cancel = page.getByRole("button", { name: "Cancel", exact: true });
  await expect.element(cancel).toHaveFocus();
  await expect.element(line).toHaveAttribute("aria-expanded", "true");
  const panel = page.elementLocator(document.querySelector("[data-reset-panel]") as HTMLElement);
  await expect.element(panel).toHaveTextContent(short(last));
  await expect.element(panel).toHaveTextContent("12%");
  await expect.element(panel).toHaveTextContent("100%");
  await expect.element(panel).toHaveTextContent("This cannot be undone.");
  await expect
    .element(panel)
    .toHaveTextContent("ChatGPT says it would not take effect yet. If so, nothing is used.");
  await userEvent.keyboard("{Enter}");
  await expect.element(line).toHaveFocus();
  await expect.element(line).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{Enter}");
  await expect.element(cancel).toHaveFocus();
  expect(bridge.requests(channel)).toEqual([]);
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Enter}{Enter}");
  await expect
    .element(
      page.elementLocator(
        document.querySelector("[data-reset-panel] [aria-busy=true]") as HTMLElement,
      ),
    )
    .toBeDisabled();
  expect(bridge.requests(channel)).toEqual([["acct_0", { signIn: true }]]);
  answer.resolve({ outcome: "used", left: 1 });
  await expect.element(line).toHaveAttribute("aria-expanded", "false");

  // A run-out card can already be using one. Another press would clear its sign-in.
  const card = deferred<{ outcome: "used"; left: number }>();
  bridge.answer(channel, () => card.promise);
  useShellStore.setState({ pendingUseSavedReset: "acct_1" });
  await expect.poll(() => bridge.requests(channel).length).toBe(2);
  await userEvent.click(page.getByRole("button", { name: one }));
  await expect.element(cancel).toHaveFocus();
  const use = document.querySelector<HTMLButtonElement>("[data-reset-panel] button");
  expect.soft(use?.getAttribute("aria-busy")).toBe("true");
  expect.soft(use?.disabled).toBe(true);
  use?.click();
  expect.soft(bridge.requests(channel).slice(1)).toEqual([["acct_1", { signIn: true }]]);
  card.resolve({ outcome: "used", left: 0 });
});
