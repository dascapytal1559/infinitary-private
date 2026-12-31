import { type QuotaSavedResetsView, quotaSnapshotViewSchema } from "@shared/quota";
import { deviceSignInsSchema } from "@shared/signIns";
import { describe, expect, it } from "vitest";
import { intelligencePage } from "./phonePages";

// The approved Intelligence design keeps the count on both phones and opens the desktop preview on iOS.
const now = Date.UTC(2026, 11, 30, 12);
const account = {
  id: "acct_personal",
  providerId: "openai-codex",
  kind: "subscription_oauth" as const,
  label: "Personal",
  enabled: true,
  connected: true,
  pinned: false,
  createdAt: now,
};
function rows(savedResets?: QuotaSavedResetsView, resetPanels = true) {
  const snapshot = quotaSnapshotViewSchema.parse({
    generatedAt: new Date(now).toISOString(),
    fetchedAt: now,
    providers: [
      {
        provider: "codex",
        label: "Codex",
        accountId: account.id,
        status: "ok",
        stale: false,
        windows: [{ id: "weekly", label: "weekly", percentRemaining: 12 }],
        savedResets,
      },
    ],
  });
  const device = deviceSignInsSchema.parse({
    deviceId: "builder",
    name: "Builder Mac",
    onThisMac: false,
    reach: "in-reach",
    savedReset: true,
    flows: [],
    signIns: { providers: [], accounts: [account], quota: snapshot },
  });
  return intelligencePage({
    accounts: [account],
    snapshot,
    providers: [],
    devices: [device, { ...device, deviceId: "older", savedReset: false }],
    home: "Studio",
    firstmateAccount: null,
    now,
    resetPanels,
  }).groups.map((group) => group.rows[0]);
}

describe("saved Codex resets in phone Intelligence", () => {
  it("separates the fold from state, with each expiry, the warning and the owning computer", () => {
    const [home, remote, older] = rows({
      available: 2,
      applicable: 1,
      details: [14, 28].map((day) => ({
        type: "codex_rate_limits",
        expiresAtMs: new Date(2027, 0, day, 12).getTime(),
      })),
    });
    expect(home?.resets).toMatchObject({
      line: "2 saved resets\u2003first expires Jan 14",
      computer: "Studio",
      items: [
        { name: "Weekly reset", expiry: expect.stringContaining("Jan 14") },
        { name: "Weekly reset", expiry: expect.stringContaining("Jan 28") },
      ],
      warning:
        "Refills the weekly allowance from 12% to 100%. Codex uses the reset that expires first. This cannot be undone.",
    });
    expect(home?.resets?.deviceId).toBeUndefined();
    expect(home?.state?.text ?? "").not.toContain("saved resets");
    expect(remote?.resets).toMatchObject({ deviceId: "builder", computer: "Builder Mac" });
    expect(older?.resets).toBeUndefined();
    expect(older?.state?.text).toContain("2 saved resets");
  });

  it("keeps an undated count and the no-effect note without offering anything at zero or unknown", () => {
    const reading = { available: 1, applicable: 0 };
    expect(rows(reading)[0]?.resets).toMatchObject({
      line: "1 saved reset",
      items: [],
      note: "ChatGPT says it would not take effect yet. If so, nothing is used.",
    });
    expect(rows(reading, false)[0]?.state?.text).toBe("1 saved reset");
    for (const row of [...rows({ available: 0 }), ...rows()]) {
      expect(row?.resets).toBeUndefined();
      expect(row?.state?.text ?? "").not.toContain("saved reset");
    }
  });
});
