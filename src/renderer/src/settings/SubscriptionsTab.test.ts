import type { AccountScore } from "@shared/accountScores";
import type { AccountView } from "@shared/accounts";
import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import {
  CLAUDE_ACCESS_ALLOWANCE_TEXT,
  CLAUDE_ACCESS_LABEL,
  CLAUDE_ACCESS_REFUSED_TEXT,
  CLAUDE_ACCESS_TRY_AGAIN_LABEL,
  CLAUDE_GATEWAY_LABEL,
} from "@shared/claudeAccess";
import { CLAUDE_CLIENT_MISSING_TEXT, claudeClientOutdatedText } from "@shared/claudeClient";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { QuotaCreditsView, QuotaProviderView } from "@shared/quota";
import { KEYCHAIN_VALUE_FAILURE_DETAIL } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { accountSettingItems, keepGoingItem } from "./AccountRow";
import { ACCOUNT_DRAWS } from "./accountPresses";
import { accountsSummary, offersKeepGoing } from "./accountRows";
import { firstmateAccountChoices, rowView } from "./SubscriptionsTab";
import { SUBSCRIPTIONS_WORDS } from "./subscriptionsWords";

const account: AccountView = {
  id: "acct_cl1",
  providerId: "anthropic-claude",
  kind: "subscription_oauth",
  label: "Personal",
  enabled: true,
  connected: true,
  pinned: false,
  createdAt: 1,
};

describe("Subscriptions rowView: Keychain VALUE refusal", () => {
  it("shows the sensor's reason as a retryable failure, never a meter and never sign-in", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_cl1",
      status: "unavailable",
      reason: "keychain_access_denied",
      detail: KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_access_denied,
      stale: false,
      windows: [],
    };
    const view = rowView(account, row, Date.now());
    expect(view.kind).toBe("unavailable");
    expect(view.stateText).toBe(KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_access_denied);
    expect(view.retry).toBe(true);
    expect(view.signIn).toBe(false);
    expect(view.meters).toEqual([]);
  });

  it("a locked store tells the truth: locked, and Retry asks to unlock it", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_cl1",
      status: "unavailable",
      reason: "keychain_locked",
      detail: KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_locked,
      stale: false,
      windows: [],
    };
    const view = rowView(account, row, Date.now());
    expect(view.retry).toBe(true);
    expect(view.signIn).toBe(false);
    expect(view.stateText).toBe(
      "macOS has locked your saved passwords. Retry, then enter your password to unlock them.",
    );
    // No grant dialog appears for a locked store, and the machinery word
    // stays off Settings (phase5-quota.spec.ts).
    expect(view.stateText).not.toMatch(/Always Allow|keychain/i);
  });

  it("the grant refusal keeps its Always Allow instruction", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_cl1",
      status: "unavailable",
      reason: "keychain_access_denied",
      detail: KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_access_denied,
      stale: false,
      windows: [],
    };
    expect(rowView(account, row, Date.now()).stateText).toMatch(/Retry, then choose Always Allow/);
  });

  it("keeps last-known-good meters with a Retry when the refresh was a Keychain refusal", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_cl1",
      status: "unavailable",
      reason: "keychain_access_denied",
      detail: KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_access_denied,
      stale: true,
      measuredAt: Date.now() - 3_600_000,
      windows: [{ id: "session", label: "session", percentRemaining: 74, pace: "behind" }],
    };
    const view = rowView(account, row, Date.now());
    expect(view.kind).toBe("stale");
    expect(view.retry).toBe(true);
    expect(view.meters[0]?.percent).toBe(74);
    expect(view.signIn).toBe(false);
    expect(view.stateText).toBe(KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_access_denied);
  });

  it("a terminal auth_required row keeps the Sign in CTA, even with last-known-good windows", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_cl1",
      status: "auth_required",
      reason: "rejected_after_renewal",
      stale: true,
      measuredAt: Date.now() - 3_600_000,
      windows: [{ id: "session", label: "session", percentRemaining: 74, pace: "behind" }],
    };
    const view = rowView(account, row, Date.now());
    expect(view.kind).toBe("auth");
    expect(view.signIn).toBe(true);
    expect(view.retry).toBe(false);
    expect(view.stateText).toBe("Sign in again to see your allowance.");
    expect(view.meters).toEqual([]);
  });

  it("local needsReauth proof is the same CTA, even before a quota row lands", () => {
    const view = rowView({ ...account, needsReauth: true }, undefined, Date.now());
    expect(view.kind).toBe("auth");
    expect(view.signIn).toBe(true);
    expect(view.retry).toBe(false);
    expect(view.stateText).toBe("Sign in again to see your allowance.");
    expect(view.dot).toBe("danger");
    expect(view.stateTone).toBe("danger");
  });

  it("a no-interactive-session failure is retryable and never a re-auth CTA", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_cl1",
      status: "unavailable",
      reason: "keychain_no_interactive_session",
      detail: KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_no_interactive_session,
      stale: false,
      windows: [],
    };
    const view = rowView(account, row, Date.now());
    expect(view.kind).toBe("unavailable");
    expect(view.stateText).toBe(KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_no_interactive_session);
    expect(view.retry).toBe(true);
    expect(view.signIn).toBe(false);
  });

  it("a missing grant is retryable and says the words the macOS dialog uses", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_cl1",
      status: "unavailable",
      reason: "keychain_needs_grant",
      detail: KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_needs_grant,
      stale: false,
      windows: [],
    };
    const view = rowView(account, row, Date.now());
    expect(view.kind).toBe("unavailable");
    expect(view.retry).toBe(true);
    expect(view.signIn).toBe(false);
    // "Always Allow" is the difference between asking once and asking every
    // launch, so the row has to name the button rather than just say Retry.
    expect(view.stateText).toContain("Always Allow");
  });

  it("an unreadable store is retryable and never a re-auth CTA", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_cl1",
      status: "unavailable",
      reason: "keychain_unreadable",
      detail: KEYCHAIN_VALUE_FAILURE_DETAIL.keychain_unreadable,
      stale: false,
      windows: [],
    };
    const view = rowView(account, row, Date.now());
    expect(view.kind).toBe("unavailable");
    expect(view.retry).toBe(true);
    expect(view.signIn).toBe(false);
  });
});

describe("Subscriptions rowView: the machine has no Claude Code (F14)", () => {
  it("shows the backend's sentence with a not-ready dot, and neither a meter nor a sign-in", () => {
    const missing: AccountView = { ...account, detail: CLAUDE_CLIENT_MISSING_TEXT };
    const view = rowView(missing, undefined, Date.now());
    expect(view.stateText).toBe(CLAUDE_CLIENT_MISSING_TEXT);
    expect(view.dot).toBe("warn");
    expect(view.dotLabel).toBe("not ready");
    expect(view.signIn).toBe(false);
    expect(view.retry).toBe(false);
    expect(view.meters).toEqual([]);
    expect(view.stateTone).toBeUndefined();
  });

  it("keeps the sentence over a quota reading, because the remedy is the client, not the meter", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_cl1",
      status: "ok",
      stale: false,
      windows: [],
    };
    const outdated = claudeClientOutdatedText("2.1.100", "2.1.234");
    const view = rowView({ ...account, detail: outdated }, row, Date.now());
    expect(view.stateText).toBe(outdated);
    expect(view.meters).toEqual([]);
  });

  it("gives a sign-out precedence: a disconnected row is first-run copy, not the client sentence", () => {
    const view = rowView(
      { ...account, connected: false, detail: CLAUDE_CLIENT_MISSING_TEXT },
      undefined,
      Date.now(),
    );
    expect(view.kind).toBe("disconnected");
    expect(view.stateText).toBe(SUBSCRIPTIONS_WORDS.claudeFirstRun);
  });
});

// The approved plan: each Claude row says which login it uses, so a person
// can tell an account signed in for Infinitary only from one still on the
// Terminal's login (docs/claude-client.md).
describe("Subscriptions rowView: which login a Claude row uses", () => {
  it("names an own folder's login and the Terminal's after the plan and email", () => {
    const own = { ...account, plan: "Max", identity: "alex@example.com" };
    expect(rowView({ ...own, claudeLogin: "own-folder" }, undefined, 0).sub).toBe(
      "Max\u2003alex@example.com\u2003signed in for Infinitary only",
    );
    expect(rowView({ ...own, claudeLogin: "terminal" }, undefined, 0).sub).toBe(
      "Max\u2003alex@example.com\u2003the Claude sign-in your terminal uses",
    );
  });

  // INF-16373's approved plan, part email-once: a row says an account's email
  // once. A Claude account is named by the email that signed in, so its second
  // line leaves the email out; a renamed account still shows it there.
  it("says the email once when the row's name is that email", () => {
    const claude: AccountView = {
      ...account,
      label: "alex@example.com",
      identity: "alex@example.com",
      plan: "Max",
      claudeLogin: "own-folder",
    };
    expect(rowView(claude, undefined, 0).sub).toBe("Max\u2003signed in for Infinitary only");
    expect(rowView({ ...claude, label: "Work" }, undefined, 0).sub).toBe(
      "Max\u2003alex@example.com\u2003signed in for Infinitary only",
    );
  });
});

describe("Subscriptions rowView: Claude first-run", () => {
  const unsigned: AccountView = { ...account, connected: false };

  it("treats a missing Claude login as first-run, not a failed re-auth", () => {
    const view = rowView(unsigned, undefined, Date.now());
    expect(view.kind).toBe("disconnected");
    expect(view.stateText).toBe(SUBSCRIPTIONS_WORDS.claudeFirstRun);
    expect(view.signIn).toBe(true);
    expect(view.stateTone).toBeUndefined();
    expect(view.dot).toBe("ring");
    expect(view.dotLabel).toBe("not signed in yet");
    expect(view.meters).toEqual([]);
  });

  it("keeps a disconnected non-Claude row as sign-in-again", () => {
    const other: AccountView = { ...unsigned, providerId: "openrouter" };
    const view = rowView(other, undefined, Date.now());
    expect(view.stateText).toBe("Sign in again.");
    expect(view.stateTone).toBe("danger");
    expect(view.signIn).toBe(true);
    expect(view.dot).toBe("danger");
  });
});

describe("Subscriptions rowView: pending first read vs no reader", () => {
  const NO_READER = "API key set, Infinitary doesn't read the allowance for this provider.";

  it("a sensed provider with no snapshot row yet is reading, never the no-reader sentence", () => {
    for (const providerId of ["openai-codex", "xai", "anthropic-claude"] as const) {
      const sensed: AccountView = {
        ...account,
        id: `acct_${providerId}`,
        providerId,
        kind: providerId === "xai" ? "api_key" : "subscription_oauth",
      };
      const view = rowView(sensed, undefined, Date.now());
      expect(view.kind).toBe("pending");
      expect(view.stateText).toBe("reading…");
      expect(view.dot).toBe("ring");
      expect(view.dotLabel).toMatch(/reading…$/);
      expect(view.stateText).not.toContain("doesn't read the allowance");
      expect(view.meters).toEqual([]);
      expect(view.signIn).toBe(false);
    }
  });

  it("OpenRouter with no row keeps the no-reader sentence", () => {
    const openrouter: AccountView = {
      ...account,
      id: "acct_or",
      providerId: "openrouter",
      kind: "api_key",
    };
    const view = rowView(openrouter, undefined, Date.now());
    expect(view.kind).toBe("no_row");
    expect(view.stateText).toBe(NO_READER);
    expect(view.dotLabel).toBe("API key set, no allowance reading");
  });

  it("a failed first read leaves pending and uses the sensor's own status", () => {
    const row: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: account.id,
      status: "unavailable",
      reason: "network",
      detail: "Your allowance couldn't be read just now.",
      stale: false,
      windows: [],
    };
    const view = rowView(account, row, Date.now());
    expect(view.kind).toBe("unavailable");
    expect(view.stateText).toBe("Your allowance couldn't be read just now.");
    expect(view.stateText).not.toBe("reading…");
  });
});

describe("Firstmate account choices", () => {
  const codex = (id: string, label: string, extra: Partial<AccountView> = {}): AccountView => ({
    ...account,
    id,
    providerId: "openai-codex",
    label,
    ...extra,
  });
  const noRow = () => undefined;

  it("lists only the accounts of the provider Firstmate answers with, in the list's order", () => {
    const accounts = [
      codex("acct_cx1", "Personal"),
      account,
      codex("acct_cx2", "Work", { pinned: true }),
    ];
    expect(firstmateAccountChoices(accounts, "openai-codex", noRow, Date.now())).toEqual([
      { id: "acct_cx1", label: "Personal" },
      { id: "acct_cx2", label: "Work" },
    ]);
  });

  it("offers no choice for a provider with one account, or before Firstmate has one", () => {
    const accounts = [codex("acct_cx1", "Personal"), account];
    expect(firstmateAccountChoices(accounts, "openai-codex", noRow, Date.now())).toEqual([]);
    expect(firstmateAccountChoices(accounts, "anthropic-claude", noRow, Date.now())).toEqual([]);
    expect(firstmateAccountChoices(accounts, undefined, noRow, Date.now())).toEqual([]);
  });

  it("offers no choice unless two accounts can answer, however many are listed", () => {
    const accounts = [
      codex("acct_cx1", "Personal"),
      codex("acct_cx2", "Old team", { enabled: false }),
      codex("acct_cx3", "Lapsed", { needsReauth: true }),
    ];
    expect(firstmateAccountChoices(accounts, "openai-codex", noRow, Date.now())).toEqual([]);
    // Old team resumed: two can answer, and the lapsed one stays listed.
    const resumed = accounts.map((entry) =>
      entry.id === "acct_cx2" ? { ...entry, enabled: true } : entry,
    );
    expect(
      firstmateAccountChoices(resumed, "openai-codex", noRow, Date.now()).map((choice) => [
        choice.id,
        choice.unavailable,
      ]),
    ).toEqual([
      ["acct_cx1", undefined],
      ["acct_cx2", undefined],
      ["acct_cx3", "sign in again"],
    ]);
  });

  it("keeps an account that cannot run Firstmate listed, with its row's word for why", () => {
    const accounts = [
      codex("acct_cx1", "Personal"),
      codex("acct_cx2", "Old team", { enabled: false }),
      codex("acct_cx3", "Lapsed", { needsReauth: true }),
      codex("acct_cx4", "Signed out", { connected: false }),
      codex("acct_cx5", "No client", { detail: "Something it needed is missing on this Mac." }),
      codex("acct_cx6", "Work"),
    ];
    const rejected: QuotaProviderView = {
      provider: "codex",
      label: "Codex",
      accountId: "acct_cx1",
      status: "auth_required",
      stale: false,
      windows: [],
    };
    const choices = firstmateAccountChoices(accounts, "openai-codex", noRow, Date.now());
    expect(choices.map((choice) => [choice.label, choice.unavailable])).toEqual([
      ["Personal", undefined],
      ["Old team", "paused"],
      ["Lapsed", "sign in again"],
      ["Signed out", "sign in again"],
      ["No client", "not ready"],
      ["Work", undefined],
    ]);
    // The vendor's own refusal of a sign-in counts the same as local proof,
    // which leaves one account that can answer: no choice.
    const read = firstmateAccountChoices(
      accounts,
      "openai-codex",
      (entry) => (entry.id === "acct_cx1" ? rejected : undefined),
      Date.now(),
    );
    expect(read).toEqual([]);
  });

  // INF-9071 part 1: one-active providers (Antigravity) list only the active account
  // in the First mate account picker, and offer Make active in non-active rows' menus.
  it("lists only the active account for a one-active provider and offers Make active on non-active rows", () => {
    const ag = (id: string, label: string, extra: Partial<AccountView> = {}): AccountView => ({
      ...account,
      id,
      providerId: ANTIGRAVITY_PROVIDER_ID,
      label,
      ...extra,
    });
    const active = ag("acct_ag1", "Personal", { pinned: true });
    const other = ag("acct_ag2", "Work", { pinned: false });
    const paused = ag("acct_ag3", "Spare", { pinned: false, enabled: false });
    // Even with multiple enabled Antigravity accounts, only the active one is eligible,
    // so the multi-account picker returns [].
    expect(
      firstmateAccountChoices([active, other], ANTIGRAVITY_PROVIDER_ID, noRow, Date.now()),
    ).toEqual([]);

    const noop = { onTogglePin: () => {}, onStartRename: () => {}, onSetEnabled: () => {} };
    expect(accountSettingItems(active, noop).prefer).toBeNull();
    const makeActive = accountSettingItems(other, noop).prefer;
    expect(makeActive).toMatchObject({ id: "make-active", label: "Make active" });
    expect(makeActive && "checked" in makeActive ? makeActive.checked : undefined).toBeUndefined();
    expect(accountSettingItems(paused, noop).prefer).toMatchObject({
      id: "make-active",
      disabled: true,
    });
  });
});

describe("Subscriptions rowView: scope forecasts", () => {
  const now = 1_800_000_000_000;
  const hour = 3600_000;
  const modelWindow = {
    id: "model:opus",
    label: "Opus",
    percentRemaining: 90,
    resetsAtMs: now + hour / 2,
    windowSeconds: 3600,
  };
  const view = (windows: QuotaProviderView["windows"], extra: Partial<QuotaProviderView> = {}) =>
    rowView(
      account,
      {
        provider: "claude",
        label: "Claude",
        status: "ok",
        stale: false,
        windows,
        ...extra,
      },
      now,
    );

  it("never warns of model-only exhaustion beyond or exactly at reset", () => {
    for (const percentRemaining of [90, 50, 100]) {
      expect(view([{ ...modelWindow, percentRemaining }]).verdict).toBeUndefined();
    }
  });

  // The captain: remove "empty in " estimation.
  it("says nothing of exhaustion before reset, and empty now for an already empty model scope", () => {
    expect(view([{ ...modelWindow, percentRemaining: 10 }]).verdict).toBeUndefined();
    expect(view([{ ...modelWindow, percentRemaining: 0 }]).verdict).toEqual({
      text: "empty now",
      tone: "danger",
    });
  });

  it("never bypasses an unread or unmeasurable account-wide bound", () => {
    for (const missing of [
      { id: "session", label: "session" },
      { id: "session", label: "session", percentRemaining: 95 },
      {
        id: "session",
        label: "session",
        percentRemaining: 95,
        resetsAtMs: now - 1,
        windowSeconds: 3600,
      },
    ]) {
      for (const percentRemaining of [90, 0]) {
        expect(view([missing, { ...modelWindow, percentRemaining }]).verdict).toBeUndefined();
      }
      expect(view([missing, { ...modelWindow, id: "weekly" }]).verdict).toBeUndefined();
    }
  });

  it("keeps the account-wide scope authoritative and excludes extra usage", () => {
    expect(
      view([
        { ...modelWindow, id: "session" },
        { ...modelWindow, percentRemaining: 0 },
      ]).verdict,
    ).toBeUndefined();
    expect(
      view([{ ...modelWindow, id: "extra_usage", percentRemaining: 0 }]).verdict,
    ).toBeUndefined();
  });

  it("selects the lowest model scope without ignoring another scope's unread bound", () => {
    const lower = { ...modelWindow, id: "model:fable", percentRemaining: 0 };
    expect(view([modelWindow, lower]).verdict).toEqual({ text: "empty now", tone: "danger" });
    expect(view([lower, modelWindow]).verdict).toEqual({ text: "empty now", tone: "danger" });
    const unread = { id: "model:opus:1h", label: "Opus" };
    expect(view([modelWindow, lower, unread]).verdict).toBeUndefined();
    expect(view([unread, modelWindow, lower]).verdict).toBeUndefined();
  });

  it("derives nothing from an untriggered, stale or expired reading", () => {
    expect(
      view([{ id: "model:opus", label: "Opus", percentRemaining: 100 }]).verdict,
    ).toBeUndefined();
    expect(view([{ ...modelWindow, resetsAtMs: now }]).verdict).toBeUndefined();
    expect(view([modelWindow], { stale: true, measuredAt: now - hour }).verdict).toEqual({
      text: "as of 1h ago",
      tone: "warn",
    });
  });
});

// The ask: "Rather than on pace. I would like to design an indicator for a scoring indicator each
// is getting", with each state as the approved plan drew it.
describe("Subscriptions rowView: the account's score", () => {
  const now = 1_800_000_000_000;
  const day = 86_400_000;
  const reading: QuotaProviderView = {
    provider: "claude",
    label: "Claude",
    status: "ok",
    stale: false,
    windows: [
      {
        id: "seven_day",
        label: "Weekly",
        percentRemaining: 60,
        windowSeconds: 604_800,
        resetsAtMs: now + 3 * day,
      },
      {
        id: "model:fable",
        label: "Fable",
        percentRemaining: 20,
        windowSeconds: 604_800,
        resetsAtMs: now + 3 * day,
      },
    ],
  };
  const drawn = (
    score: Partial<AccountScore>,
    row: QuotaProviderView = reading,
    on: Partial<AccountView> = {},
  ) =>
    rowView({ ...account, ...on }, row, now, {
      accountId: account.id,
      tasks: 0,
      points: 0,
      ...score,
    });

  it("reads one decimal below 10 and whole from 10, by the rounded figure", () => {
    expect([0.04, 0.96, 9.94, 9.96, 42.42].map((score) => drawn({ score }).score?.text)).toEqual([
      "0",
      "1.0",
      "9.9",
      "10",
      "42",
    ]);
  });

  it("puts next on the account the home names, and says in full what the figure means", () => {
    expect(
      drawn({
        score: 2.52,
        next: true,
        windowId: "seven_day",
        tasks: 2,
        points: 1.5,
        others: [{ windowId: "model:fable", score: 0.84, namedOnly: true }],
      }).score,
    ).toEqual({
      text: "2.5",
      next: "next",
      tone: "next",
      label:
        "Score 2.5, set by Weekly. The next ordinary task goes to this account. 2 running or just-placed tasks count and set aside 1.5%. Fable gives 0.8, only for tasks that name its model.",
    });
    expect(drawn({ score: 2.52, windowId: "seven_day" }).score).toEqual({
      text: "2.5",
      tone: "ranked",
      label: "Score 2.5, set by Weekly.",
    });
  });

  it("draws a dash and why where there is no score to rank by", () => {
    const kept = drawn({ keptForFirstMate: true });
    expect(kept.score).toMatchObject({ text: "—", tone: "quiet" });
    expect(kept.verdict).toEqual({ text: "kept for first mate", tone: "neutral" });
    const old = drawn({}, { ...reading, stale: true, measuredAt: now - 3 * 3_600_000 });
    expect(old.score).toMatchObject({ text: "—", tone: "quiet" });
    expect(old.verdict).toEqual({ text: "as of 3h ago", tone: "warn" });
  });

  it("draws a quiet 0 and empty now on a used-up allowance, one only the provider refuses included", () => {
    const spent = drawn({ score: 0, spent: true, windowId: "seven_day" });
    expect(spent.score).toMatchObject({ text: "0", tone: "quiet" });
    expect(spent.verdict).toEqual({ text: "empty now", tone: "danger" });
  });

  it("draws an account no level uses quietly", () => {
    expect(drawn({ score: 1.4, namedOnly: true }).score).toMatchObject({
      text: "1.4",
      tone: "quiet",
    });
  });

  it("draws no score on a paused or signed-out row", () => {
    expect(drawn({ score: 2 }, reading, { enabled: false }).score).toBeUndefined();
    expect(drawn({ score: 2 }, reading, { needsReauth: true }).score).toBeUndefined();
  });
});

describe("Subscriptions rowView: a withholding cut-off", () => {
  const ok: QuotaProviderView = {
    provider: "claude",
    label: "Claude",
    accountId: "acct_cl1",
    status: "ok",
    stale: false,
    windows: [
      {
        id: "session",
        label: "session",
        percentRemaining: 42,
        pace: "on_pace",
        resetsAtMs: Date.now() + 3_600_000,
      },
    ],
  };

  it("shows a sign-out hold, and Sign in, while the allowance still reads", () => {
    const view = rowView({ ...account, cutOff: { class: "signed_out", since: 1 } }, ok, Date.now());
    expect(view.meters).toHaveLength(1);
    expect(view.dotLabel).toBe(SUBSCRIPTIONS_WORDS.signedOutHoldLabel);
    expect(view.stateText).toBe(SUBSCRIPTIONS_WORDS.signedOutHoldText);
    expect(view.signIn).toBe(true);
  });

  // Outside issue #2408: the row asked for a sign-in that an address in the settings had refused.
  it("names an address that refused, with Try again and, until a reading is accepted, Sign in, whether or not the allowance reads", () => {
    const gateway = { source: "claude-settings" as const, said: "Only its own key." };
    const unread: QuotaProviderView = { ...ok, status: "error", windows: [] };
    for (const reading of [ok, unread]) {
      const row = (accepted?: true) =>
        rowView(
          {
            ...account,
            cutOff: {
              class: "signed_out",
              since: 1,
              gateway: { ...gateway, ...(accepted ? { accepted } : {}) },
            },
          },
          reading,
          Date.now(),
        );
      expect(row().dotLabel).toBe("address refused");
      expect(row()).toMatchObject({ tryAgain: true, signIn: true });
      expect(row().signInLabel).toBeUndefined();
      expect(row().stateText).toContain("press Sign in.");
      expect(row().stateText).toContain("Only its own key.");
      expect(row().stateText).toContain("Anthropic");
      expect(row(true).stateText).toContain("Only its own key.");
      expect(row(true)).toMatchObject({ tryAgain: true, signIn: false });
      expect(row(true).stateText).not.toContain("Anthropic");
      // A row with only Try again still counts as one waiting for a press.
      for (const waiting of [row(), row(true)])
        expect(accountsSummary([waiting])).toBe("1 account\u20031 needs a sign-in");
    }
  });

  // Outside issue #2408's Try again, shown at the press as every Settings change is (primitives/predicted-changes.md).
  it("shows the pressed account's row waiting for nothing at the press, and leaves another's refusal", () => {
    const cutOff = {
      class: "signed_out" as const,
      since: 1,
      gateway: { source: "claude-settings" as const, said: "Only its own key." },
    };
    const accounts = [
      { ...account, cutOff },
      { ...account, id: "acct_cl2", cutOff },
    ];
    const rows = ACCOUNT_DRAWS.tryAgain(account.id)(accounts).map((drawn) =>
      rowView(drawn, ok, Date.now()),
    );
    expect(rows.map((row) => [row.tryAgain, row.signIn])).toEqual([
      [undefined, false],
      [true, true],
    ]);
  });

  it("shows a refusal without offering Sign in", () => {
    const view = rowView({ ...account, cutOff: { class: "refused", since: 1 } }, ok, Date.now());
    expect(view.stateText).toBe(SUBSCRIPTIONS_WORDS.refusedHoldText);
    expect(view.signIn).toBe(false);
    expect(view.meters).toHaveLength(1);
  });

  // INF-8330: Claude's "Credit balance is too low" read as "This sign-in is
  // being refused." beside "Extra usage off", naming neither credits nor
  // extra usage.
  it("names a credits refusal as credits, not as a refused sign-in", () => {
    const view = rowView(
      { ...account, cutOff: { class: "refused", since: 1, credits: true } },
      ok,
      Date.now(),
    );
    expect(view.dotLabel).toBe("needs credits");
    expect(view.stateText).toBe("This sign-in's credit balance is too low.");
    expect(view.stateTone).toBe("danger");
    expect(view.signIn).toBe(false);
    expect(view.meters).toHaveLength(1);
  });
});

/**
 * A Claude row on access an organization or the person set up for Claude
 * Code (INF-3449, the accepted plan: "The row says the access is set up by
 * the organization, shows no plan, and shows the allowance as not measured,
 * never zero"; a refused token command, or an address's own key, is renewed
 * where Claude Code's is, never through a browser sign-in).
 */
describe("Subscriptions rowView: Claude access set up for Claude Code", () => {
  const organization: AccountView = { ...account, kind: "api_key", access: "organization" };
  const notMeasured: QuotaProviderView = {
    provider: "claude",
    label: "Claude",
    accountId: "acct_cl1",
    status: "not_measured",
    stale: false,
    windows: [],
    detail: CLAUDE_ACCESS_ALLOWANCE_TEXT.organization,
  };

  it("names the organization in place of a plan and says the allowance is not measured", () => {
    const view = rowView({ ...organization, plan: "max" }, notMeasured, Date.now());
    expect(view.sub).toBe(CLAUDE_ACCESS_LABEL.organization);
    expect(view.meters).toHaveLength(0);
    expect(view.stateText).toBe(CLAUDE_ACCESS_ALLOWANCE_TEXT.organization);
    expect(view.signIn).toBe(false);
  });

  it("asks to renew a refused token command and offers Try again, never Sign in", () => {
    const view = rowView(
      { ...organization, cutOff: { class: "signed_out", since: 1 } },
      notMeasured,
      Date.now(),
    );
    expect(view.stateText).toBe(CLAUDE_ACCESS_REFUSED_TEXT.organization);
    expect(view.signIn).toBe(true);
    expect(view.signInLabel).toBe(CLAUDE_ACCESS_TRY_AGAIN_LABEL);
  });

  it("drops the email a subscription reading left behind once the access serves", () => {
    // An account signed in with a subscription before the update keeps the
    // email its last readings named; on access, it is not who signs in.
    const view = rowView(
      { ...organization, identity: "kun@example.com" },
      { ...notMeasured, account: "kun@example.com" },
      Date.now(),
    );
    expect(view.sub).toBe(CLAUDE_ACCESS_LABEL.organization);
  });

  it("says a subscription's requests go to the address in Claude Code's settings", () => {
    const view = rowView(
      { ...account, identity: "kun@example.com", plan: "Max", gateway: "claude-settings" },
      undefined,
      Date.now(),
    );
    expect(view.sub).toBe(
      `Max\u2003kun@example.com\u2003${CLAUDE_GATEWAY_LABEL["claude-settings"]}`,
    );
  });

  it("names the person's own Claude Code settings when the access is theirs", () => {
    const view = rowView(
      { ...account, kind: "api_key", access: "claude-settings" },
      notMeasured,
      Date.now(),
    );
    expect(view.sub).toBe(CLAUDE_ACCESS_LABEL["claude-settings"]);
  });
});

/**
 * The reader-claude-access part of the approved hub allowance plan: the
 * not-measured line names the allowance reader, and a row it measures
 * shows its windows with their age and a Reader tag.
 */
describe("Subscriptions rowView: an allowance reader on Claude Code access", () => {
  const now = Date.parse("2026-12-04T09:00:00Z");
  const access: AccountView = { ...account, kind: "api_key", access: "claude-settings" };
  const withReader: AccountView = { ...access, allowanceReader: "hub-usage --json" };
  const notMeasured: QuotaProviderView = {
    provider: "claude",
    label: "Claude",
    accountId: "acct_cl1",
    status: "not_measured",
    stale: false,
    windows: [],
    reason: "claude_access",
    detail: CLAUDE_ACCESS_ALLOWANCE_TEXT["claude-settings"],
  };
  const read: QuotaProviderView = {
    provider: "claude",
    label: "Claude",
    accountId: "acct_cl1",
    status: "ok",
    stale: false,
    measuredAt: now - 3 * 60_000,
    windows: [{ id: "seven_day", label: "weekly", percentRemaining: 62 }],
  };

  it("names the reader on the not-measured line of access with none", () => {
    const view = rowView(access, notMeasured, now);
    expect(view.stateText).toBe(
      `${CLAUDE_ACCESS_ALLOWANCE_TEXT["claude-settings"]} ${m.settingsSubscriptionsReaderLine()}`,
    );
    expect(view.meters).toEqual([]);
    expect(view.reader).toBeUndefined();
  });

  it("shows the windows a reader read, how old they are, and a Reader tag", () => {
    const view = rowView(withReader, read, now);
    expect(view.kind).toBe("ok");
    expect(view.meters.map((meter) => [meter.label, meter.percent])).toEqual([["weekly", 62]]);
    // The age stays on one line: its spaces do not break.
    expect(view.sub).toBe(
      `${CLAUDE_ACCESS_LABEL["claude-settings"]}\u2003${m.settingsSubscriptionsAsOfMinutes({ minutes: "3" }).replaceAll(" ", "\u00a0")}`,
    );
    expect(view.reader).toBe(true);
  });

  it("keeps the last windows with their age and says why a later run read nothing", () => {
    const failed = {
      ...read,
      status: "unavailable" as const,
      stale: true,
      reason: "reader_timeout",
      detail: m.settingsSubscriptionsReaderTimeout(),
    };
    const view = rowView(withReader, failed, now);
    expect(view.kind).toBe("stale");
    expect(view.meters.map((meter) => meter.percent)).toEqual([62]);
    expect(view.verdict?.text).toBe(m.settingsSubscriptionsAsOfMinutes({ minutes: "3" }));
    expect(view.stateText).toBe(m.settingsSubscriptionsReaderTimeout());
  });
});

describe("Subscriptions rowView: credits past the allowance (INF-4104 piece 1)", () => {
  const now = 1_800_000_000_000;
  const reading = (
    provider: string,
    credits: QuotaProviderView["credits"],
    extra: Partial<QuotaProviderView> = {},
  ): QuotaProviderView => ({
    provider,
    label: provider,
    status: "ok",
    stale: false,
    windows: [{ id: "five_hour", label: "session", percentRemaining: 0 }],
    ...(credits ? { credits } : {}),
    ...extra,
  });
  const where = (site: string) => m.settingsSubscriptionsCreditsWhere({ site });

  it("says what the provider says, then where to change it", () => {
    expect(
      rowView(account, reading("claude", { state: "available", usedPercent: 12, inUse: true }), now)
        .credits,
    ).toBe(
      `${m.settingsSubscriptionsCreditsClaudeInUseUsed({ percent: formatNumber(12) })}\u2003${where("claude.ai")}`,
    );
    expect(rowView(account, reading("claude", { state: "spent" }), now).credits).toBe(
      `${m.settingsSubscriptionsCreditsClaudeSpent()}\u2003${where("claude.ai")}`,
    );
    const codex = { ...account, providerId: "openai-codex" };
    expect(
      rowView(codex, reading("codex", { state: "available", balance: "32684.7473575000" }), now)
        .credits,
    ).toBe(
      `${m.settingsSubscriptionsCreditsCodexBalance({
        balance: formatNumber(32684.7473575, { maximumFractionDigits: 2 }),
      })}\u2003${where("chatgpt.com")}`,
    );
  });

  // The captain: "remove extra usage off line as well by default, same as "No credits"".
  it("says nothing of credits that are off until the account's Keep going on credits switch is on", () => {
    for (const [provider, providerId] of [
      ["claude", account.providerId],
      ["codex", "openai-codex"],
      ["copilot", "github-copilot"],
      ["opencode-go", "opencode-go"],
    ] as const) {
      const row = reading(provider, { state: "off" });
      expect(rowView({ ...account, providerId }, row, now).credits, provider).toBeUndefined();
    }
    const keepsGoing = { ...account, keepGoingOnCredits: true };
    expect(rowView(keepsGoing, reading("claude", { state: "off" }), now).credits).toContain(
      m.settingsSubscriptionsCreditsClaudeOff(),
    );
  });

  // INF-4104 piece 2: the account's Keep going on credits switch.
  it("says the account keeps going on credits while its switch is on, in place of where to change it", () => {
    const keepsGoing = { ...account, keepGoingOnCredits: true };
    expect(
      rowView(keepsGoing, reading("claude", { state: "available", usedPercent: 12 }), now).credits,
    ).toBe(
      `${m.settingsSubscriptionsCreditsClaudeAvailableUsed({ percent: formatNumber(12) })}\u2003${m.settingsSubscriptionsCreditsKeepsGoing()}`,
    );
  });

  it("offers Keep going on credits on Claude and Codex rows, dim with the reason while credits are off", () => {
    const codex = { ...account, providerId: "openai-codex" };
    expect(offersKeepGoing(account)).toBe(true);
    expect(offersKeepGoing(codex)).toBe(true);
    expect(offersKeepGoing({ ...account, providerId: "github-copilot" })).toBe(false);
    expect(
      keepGoingItem(account, reading("claude", { state: "available" }), () => {}),
    ).toMatchObject({
      label: m.settingsSubscriptionsMenuKeepGoing(),
      detail: m.settingsSubscriptionsMenuKeepGoingDetail(),
    });
    const off = keepGoingItem(codex, reading("codex", { state: "off" }), () => {});
    expect(off).toMatchObject({
      disabled: true,
      detail: m.settingsSubscriptionsMenuKeepGoingOffCodex({ site: "chatgpt.com" }),
    });
    expect(
      keepGoingItem(
        { ...account, keepGoingOnCredits: true },
        reading("claude", { state: "off" }),
        () => {},
      ),
    ).toMatchObject({ label: m.settingsSubscriptionsMenuKeepGoing(), checked: true });
  });

  // The approved plan for OpenCode Go's credits: only its answers say what
  // the balance does, so the row says what is not known and what a refusal
  // said, and the item is never dim for a refusal.
  describe("an OpenCode Go account", () => {
    const go = { ...account, providerId: "opencode-go" };
    const on = { ...go, keepGoingOnCredits: true };
    const line = (view: typeof go, credits: QuotaCreditsView | undefined) =>
      rowView(view, reading("opencode-go", credits), now).credits;

    it("says nothing with the switch off and nothing known, and that it is not known with it on", () => {
      expect(line(go, undefined)).toBeUndefined();
      expect(line(on, undefined)).toBe("Use balance not known yet\u2003keeps going on credits");
      expect(line(on, { state: "available", inUse: true })).toBe(
        "Answering on your OpenCode balance now\u2003keeps going on credits",
      );
    });

    it("says what a refusal said and where to change it, and to press Refresh while the switch is on", () => {
      expect(line(go, { state: "spent" })).toBe(
        "OpenCode balance or budget used up\u2003change it on opencode.ai",
      );
      expect(line(on, { state: "off" })).toBe(
        "Use balance off\u2003change it on opencode.ai, then press Refresh",
      );
      expect(line(on, { state: "spent" })).toBe(
        "OpenCode balance or budget used up\u2003change it on opencode.ai, then press Refresh",
      );
    });

    it("offers the switch, never dim after a refusal", () => {
      expect(offersKeepGoing(go)).toBe(true);
      for (const state of ["off", "spent"] as const) {
        const item = keepGoingItem(go, reading("opencode-go", { state }), () => {});
        expect(item, state).not.toHaveProperty("disabled", true);
      }
    });
  });

  it("says nothing when the fact is unknown or the row is not a reading", () => {
    expect(rowView(account, reading("claude", undefined), now).credits).toBeUndefined();
    expect(rowView(account, reading("claude", { state: "unknown" }), now).credits).toBeUndefined();
    const unread = reading(
      "claude",
      { state: "available" },
      { status: "unavailable", windows: [], reason: "http_500" },
    );
    expect(rowView(account, unread, now).credits).toBeUndefined();
  });
});

// Intelligence’s saved reset panel: the count stands alone when expiry is unavailable.
describe("Subscriptions rowView: saved resets", () => {
  const now = 1_800_000_000_000;
  const codex = { ...account, providerId: "openai-codex" };
  const reading = (
    provider: string,
    savedResets: QuotaProviderView["savedResets"],
  ): QuotaProviderView => ({
    provider,
    label: provider,
    status: "ok",
    stale: false,
    windows: [{ id: "weekly", label: "weekly", percentRemaining: 16 }],
    ...(savedResets ? { savedResets } : {}),
  });

  it("says only how many the account holds without dates, whether or not one applies now", () => {
    expect(rowView(codex, reading("codex", { available: 1, applicable: 0 }), now).savedResets).toBe(
      "1 saved reset",
    );
    expect(rowView(codex, reading("codex", { available: 3 }), now).savedResets).toBe(
      "3 saved resets",
    );
  });

  it("says nothing when none are held, the count is unknown, or the provider has no saved resets", () => {
    expect(rowView(codex, reading("codex", { available: 0 }), now).savedResets).toBeUndefined();
    expect(rowView(codex, reading("codex", undefined), now).savedResets).toBeUndefined();
    expect(rowView(account, reading("claude", { available: 1 }), now).savedResets).toBeUndefined();
  });
});

// INF-8749: a Claude row on the Terminal's login keeps its own Sign in by the
// same condition that raises the once-more card, so it is still there once the
// card is gone.
describe("a Claude row still on the Terminal's login", () => {
  const terminal: AccountView = {
    ...account,
    identity: "alex@example.com",
    claudeLogin: "terminal",
  };
  it("offers its own Sign in beside its allowance, and its line names the Terminal's login", () => {
    const view = rowView(
      terminal,
      {
        provider: "claude",
        label: "Claude",
        accountId: terminal.id,
        status: "ok",
        stale: false,
        windows: [{ id: "session", label: "5h", percentRemaining: 80 }],
      },
      Date.now(),
    );
    expect(view.signIn).toBe(true);
    expect(view.meters).toHaveLength(1);
    expect(view.sub).toContain("the Claude sign-in your terminal uses");
  });

  it("offers none once it has a folder of its own, while paused, or for access a company set up", () => {
    const now = Date.now();
    expect(rowView({ ...terminal, claudeLogin: "own-folder" }, undefined, now).signIn).toBeFalsy();
    expect(rowView({ ...terminal, enabled: false }, undefined, now).signIn).toBeFalsy();
    expect(rowView({ ...terminal, access: "organization" }, undefined, now).signIn).toBeFalsy();
  });
});
