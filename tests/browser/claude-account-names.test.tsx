import type { AccountView } from "@shared/accounts";
import { claudePlaceName } from "@shared/claudeAccountPlaces";
import type { InvokeResponse } from "@shared/ipc";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaSnapshotView } from "@shared/quota";
import type { DeviceSignIns } from "@shared/signIns";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { shown, unansweredOf } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The captain, INF-1206: "lets bring back account alias in our settings page".
 * Settings -> Intelligence shows the name the panels and cards give each
 * Claude account under its email, on the first mate's computer's rows and a
 * work computer's, with the firstmate tag above the email (INF-365).
 */

function account(id: string, providerId: string, label: string): AccountView {
  return {
    id,
    providerId,
    kind: "subscription_oauth",
    label,
    ...(providerId === CLAUDE_PROVIDER_ID ? { identity: label } : {}),
    enabled: true,
    connected: true,
    pinned: false,
    createdAt: Date.parse("2026-08-01T00:00:00Z"),
  };
}

const FLAGSHIP = account("acct_claude_a", CLAUDE_PROVIDER_ID, "sam@example.com");
const SECOND = account("acct_claude_b", CLAUDE_PROVIDER_ID, "sam@work.example.org");
const CODEX = account("acct_codex", "openai-codex", "Personal");
const THERE = account("acct_claude_imac", CLAUDE_PROVIDER_ID, "alex@example.net");

const IMAC: DeviceSignIns = {
  deviceId: "imac",
  name: "iMac",
  onThisMac: false,
  reach: "in-reach",
  customApi: true,
  flows: [],
  signIns: { providers: [], accounts: [THERE], quota: null },
};

/**
 * The home's reading, with the names it lists for the panels: its own accounts
 * first, then a work computer's (`panelAccountLabels.test.ts` owns the order).
 */
const READING: QuotaSnapshotView = {
  generatedAt: "2026-12-28T00:00:00.000Z",
  fetchedAt: Date.parse("2026-12-28T00:00:00Z"),
  providers: [],
  panelSignInNames: [FLAGSHIP, SECOND, THERE].map(({ label }, place) => ({
    signIn: label,
    name: claudePlaceName(place),
  })),
};

/** What a row's name area says, one entry for each line it is drawn on, from the top. */
function linesOf(row: HTMLElement): string[] {
  const label = row.querySelector("[data-account-name]")?.parentElement;
  const parts = ([...(label?.children ?? [])] as HTMLElement[])
    .map((part) => ({ text: part.innerText.trim(), box: part.getBoundingClientRect() }))
    .sort((a, b) => a.box.top - b.box.top);
  const lines: { text: string; bottom: number }[] = [];
  for (const { text, box } of parts) {
    const line = lines.at(-1);
    if (line && box.top < line.bottom) line.text += ` ${text}`;
    else lines.push({ text, bottom: box.bottom });
  }
  return lines.map((line) => line.text.toLowerCase());
}

test("each Claude row names its account as the panels do, on a line under its email, here and on a work computer", async () => {
  const home = freshHome();
  const prefs = home["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
  const bridge = fakeBridge({
    ...home,
    "inf:shell:preferences": {
      ...prefs,
      appearance: { ...prefs.appearance, privateDetailsShown: true },
    },
  });
  bridge.answer("inf:accounts:list", [FLAGSHIP, SECOND, CODEX]);
  bridge.answer("inf:settings:firstmate-account:get", FLAGSHIP.id);
  bridge.answer("inf:quota:snapshot", READING);
  bridge.answer("inf:quota:opened", READING);
  bridge.answer("inf:devices:shown", { shown: true });
  bridge.answer("inf:devices:sign-ins", [IMAC]);
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));

  const flagship = await shown(`[data-account-row="${FLAGSHIP.id}"]`);
  await expect
    .poll(() => linesOf(flagship))
    .toEqual(["first mate", "sam@example.com", "account 1"]);
  expect(linesOf(await shown(`[data-account-row="${SECOND.id}"]`))).toEqual([
    "sam@work.example.org",
    "account 2",
  ]);
  expect(linesOf(await shown(`[data-account-row="${CODEX.id}"]`))).toEqual(["personal"]);

  await userEvent.click(await shown(`[data-computer-tab="${IMAC.deviceId}"]`));
  const there = await shown(
    `[data-device-sign-ins="${IMAC.deviceId}"] [data-account-row="${THERE.id}"]`,
  );
  expect(linesOf(there)).toEqual(["alex@example.net", "account 3"]);
  expect(unansweredOf(bridge)).toEqual([]);
});
