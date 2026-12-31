import type { AccountView } from "@shared/accounts";
import type { QuotaSnapshotView } from "@shared/quota";
import type { DeviceSignIns } from "@shared/signIns";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { APP_WINDOW, openWindow } from "./window";

// The ask: "Rather than on pace. I would like to design an indicator for a scoring indicator each is
// getting". The approved plan draws the home's score at the end of each account's row, headed once
// for the computer shown, with "next" on one account, and what it means on rest and by keyboard.
// Fixture: two Codex accounts here and one on a computer that runs work, as the home lists them.

const codex = (id: string, label: string, createdAt: number): AccountView => ({
  id,
  providerId: "openai-codex",
  kind: "subscription_oauth",
  label,
  plan: "Pro",
  enabled: true,
  connected: true,
  pinned: false,
  createdAt,
});

const NOW = Date.now();
const reading = (accountId: string, left: number, days: number) => ({
  provider: "codex",
  label: "Codex",
  accountId,
  status: "ok" as const,
  stale: false,
  measuredAt: NOW,
  windows: [
    {
      id: "weekly",
      label: "weekly",
      percentRemaining: left,
      windowSeconds: 604_800,
      resetsAtMs: NOW + days * 86_400_000,
    },
  ],
});
const quota = (
  providers: QuotaSnapshotView["providers"],
  accountScores?: QuotaSnapshotView["accountScores"],
): QuotaSnapshotView => ({
  generatedAt: new Date(NOW).toISOString(),
  fetchedAt: NOW,
  providers,
  ...(accountScores ? { accountScores } : {}),
});

const MINI: DeviceSignIns = {
  deviceId: "mini",
  name: "Mac mini",
  onThisMac: false,
  reach: "in-reach",
  flows: [],
  signIns: {
    providers: [],
    accounts: [codex("acct_there", "Builder", 1_700_000_000_000)],
    quota: quota([reading("acct_there", 60, 3)]),
  },
};

const scoreIn = (id: string) =>
  document.querySelector(`[data-account-row="${id}"] [data-account-score]`);
const digits = (id: string) => scoreIn(id)?.lastElementChild;
const heads = () =>
  [...document.querySelectorAll<HTMLElement>(".fm-subs-score-head")].filter((head) =>
    head.checkVisibility(),
  );

/**
 * How many rows of line the header's picture holds at its foot, and whether the lowest is the gray
 * hairline or the accent: in its first column, midway from the tabs to the score's head, under that
 * head, in its last column and under the chosen tab. The runner draws its page scaled to fit, so a
 * row can be a line blended with the background; its hue still tells which line it is.
 */
async function headerLine() {
  const line = document.querySelector<HTMLElement>(".fm-computer-tabs-line");
  const head = heads()[0];
  const tabs = [...(line?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
  const chosen = tabs.find((tab) => tab.ariaSelected === "true");
  const last = tabs.at(-1);
  if (!line || !head || !chosen || !last) throw new Error("no header with tabs and a score");
  const image = new Image();
  image.src = `data:image/png;base64,${await page.screenshot({ element: line, save: false })}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no drawing surface");
  context.drawImage(image, 0, 0);
  const box = line.getBoundingClientRect();
  const foot = (x: number) => {
    const column = Math.min(canvas.width - 1, Math.floor(x - box.left));
    const rows = context.getImageData(column, canvas.height - 6, 1, 6).data;
    const colors = [0, 1, 2, 3, 4, 5].map((row) => [...rows.slice(row * 4, row * 4 + 3)]);
    const drawn = colors.filter((color) => color.join() !== colors[0]?.join());
    const lowest = drawn.at(-1) ?? [0];
    const hued = Math.max(...lowest) - Math.min(...lowest) > 64;
    return { thick: drawn.length, lowest: hued ? "accent" : "gray" };
  };
  const middle = (element: Element) => {
    const { left, right } = element.getBoundingClientRect();
    return (left + right) / 2;
  };
  return {
    start: foot(box.left),
    beforeScore: foot((last.getBoundingClientRect().right + head.getBoundingClientRect().left) / 2),
    underScore: foot(middle(head)),
    end: foot(box.right - 1),
    chosen: foot(middle(chosen)),
  };
}

test("each computer's rows end with the home's scores under one head, next on one, and say what they mean by keyboard", async () => {
  await page.viewport(APP_WINDOW.width, APP_WINDOW.height);
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:accounts:list", () => [
    codex("acct_soon", "Personal", 1_700_000_000_000),
    codex("acct_later", "Work", 1_700_000_000_100),
  ]);
  bridge.answer("inf:devices:sign-ins", () => [MINI]);
  const snapshot = quota(
    [reading("acct_soon", 40, 1), reading("acct_later", 60, 6)],
    [
      { accountId: "acct_soon", score: 28, next: true, windowId: "weekly", tasks: 1, points: 1 },
      { accountId: "acct_later", score: 0.84, windowId: "weekly", tasks: 0, points: 0 },
      {
        deviceId: "mini",
        accountId: "acct_there",
        score: 2.52,
        next: true,
        windowId: "weekly",
        tasks: 0,
        points: 0,
      },
    ],
  );
  bridge.answer("inf:quota:snapshot", () => snapshot);
  bridge.answer("inf:quota:opened", () => snapshot);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));

  await shown('[data-account-row="acct_soon"] [data-account-score]');
  expect(scoreIn("acct_soon")?.textContent).toBe("next28");
  expect(scoreIn("acct_later")?.textContent).toBe("0.8");
  expect(heads().map((head) => head.textContent)).toEqual(["Score"]);
  // The head and every score's digits end on one line, the column's right edge.
  const right = (element: Element | null | undefined) => element?.getBoundingClientRect().right;
  expect(right(digits("acct_later"))).toBeCloseTo(right(digits("acct_soon")) ?? 0, 0);
  expect(right(heads()[0])).toBeCloseTo(right(digits("acct_soon")) ?? 0, 0);

  // The ask: "There seems to be a double line situation just before it hits score." One hairline runs
  // the header's whole width, and the chosen tab's 2px underline covers it, so no gray shows below.
  const hairline = { thick: 1, lowest: "gray" };
  expect(await headerLine()).toEqual({
    start: hairline,
    beforeScore: hairline,
    underScore: hairline,
    end: hairline,
    chosen: { thick: 2, lowest: "accent" },
  });

  // The ask: "standardize the font size of the next row and put the next label ... above the number".
  const size = (id: string) => getComputedStyle(digits(id) as Element).fontSize;
  expect(size("acct_soon")).toBe(size("acct_later"));
  const word = scoreIn("acct_soon")?.firstElementChild;
  const top = (element: Element | null | undefined) => element?.getBoundingClientRect().top ?? 0;
  expect(word?.getBoundingClientRect().bottom).toBeLessThanOrEqual(top(digits("acct_soon")) + 0.5);
  expect(right(word)).toBeCloseTo(right(digits("acct_soon")) ?? 0, 0);
  // The figure stands as high in its row as every other row's, and the word above it stays inside the row.
  const row = (id: string) => scoreIn(id)?.closest(".fm-subs-row");
  const drop = (id: string) => top(digits(id)) - top(row(id));
  expect(drop("acct_soon")).toBeCloseTo(drop("acct_later"), 0);
  expect(top(word)).toBeGreaterThan(top(row("acct_soon")));

  // Tab reaches the score from the row, and its label says what the figure means.
  const meaning =
    "Score 28, set by weekly. The next ordinary task goes to this account. 1 running or just-placed task counts and sets aside 1%.";
  const score = page.getByRole("img", { name: meaning, exact: true });
  // Only a key's focus shows a label, so Tab walks here from the page's first control.
  for (let stops = 0; document.activeElement !== score.element() && stops < 80; stops += 1)
    await userEvent.keyboard("{Tab}");
  expect(document.activeElement).toBe(score.element());
  await expect.element(page.getByText(meaning, { exact: true })).toBeVisible();

  await userEvent.click(page.getByRole("tab", { name: "Mac mini", exact: true }));
  await expect.poll(() => scoreIn("acct_there")?.checkVisibility()).toBe(true);
  expect(scoreIn("acct_there")?.textContent).toBe("next2.5");
  expect(heads().map((head) => head.textContent)).toEqual(["Score"]);
});
