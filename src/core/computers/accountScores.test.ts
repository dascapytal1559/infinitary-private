import type { AccountScore } from "@shared/accountScores";
import type { QuotaProviderView } from "@shared/quota";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { AT, CODEX, GROK, row, snapshot } from "../../../tests/helpers/placedWorkRecord";
import { takeOwnTurn } from "../ownTurns";
import { buildModelsCatalog } from "../quota/catalog";
import type { QuotaService } from "../quota/quotaService";
import { AccountSelector } from "../routing/accountRouter";
import { PlacedWorkScores } from "../routing/placedWork";
import { Router } from "../routing/router";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { AccountScores } from "./accountScores";

const READ_AT = AT - 60_000;
const DAY = 86_400_000;
const OPUS = { provider: "anthropic-claude", id: "claude-opus-5-6", name: "Opus" };
const FABLE = { provider: "anthropic-claude", id: "claude-fable-5-2", name: "Fable" };

function claude(
  accountId: string,
  left: { week: number; days: number; fable?: number; session?: number },
): QuotaProviderView {
  const week = { windowSeconds: 604_800, resetsAtMs: AT + left.days * DAY };
  return {
    ...row("claude", accountId),
    account: `${accountId}@example.com`,
    measuredAt: READ_AT,
    windows: [
      { id: "seven_day", label: "Weekly", percentRemaining: left.week, ...week },
      ...(left.fable !== undefined
        ? [{ id: "model:fable", label: "Fable", percentRemaining: left.fable, ...week }]
        : []),
      ...(left.session !== undefined
        ? [
            {
              id: "five_hour",
              label: "Session",
              percentRemaining: left.session,
              windowSeconds: 18_000,
              resetsAtMs: AT + 2 * 3_600_000,
            },
          ]
        : []),
    ],
  };
}

type Account = { id: string; providerId: string };
const PROVIDER_OF: Record<string, string> = {
  claude: OPUS.provider,
  grok: GROK.provider,
  codex: CODEX.provider,
};

/** The scores over real selectors, routing and task record, for this computer and those named in `there`. */
function world(input: {
  rows: QuotaProviderView[];
  /** Accounts with no reading of their own. */
  unread?: Account[];
  firstmate?: string;
  /** The models the accounts list. */
  models: (typeof OPUS)[];
  /** Those people placed at a level; every one when absent. */
  placed?: (typeof OPUS)[];
  there?: { deviceId: string; inReach: boolean; rows: QuotaProviderView[] }[];
}) {
  const db = freshDatabase();
  const placed = input.placed ?? input.models;
  const tasks = new TaskService({ db, now: () => AT });
  const decisions = new DecisionStore(db);
  const placedWork = new PlacedWorkScores(db);
  const rowsAt = (deviceId: string | null) =>
    deviceId === null
      ? input.rows
      : (input.there?.find((computer) => computer.deviceId === deviceId)?.rows ?? []);
  const selectorAt = (deviceId: string | null) => {
    const accounts: Account[] = [
      ...rowsAt(deviceId).map((reading) => ({
        id: reading.accountId ?? "",
        providerId: PROVIDER_OF[reading.provider] ?? "",
      })),
      ...(deviceId === null ? (input.unread ?? []) : []),
    ];
    return new AccountSelector({
      pool: {
        list: (providerId) =>
          accounts
            .filter((account) => providerId === undefined || account.providerId === providerId)
            .map((account) => ({ ...account, label: account.id, enabled: true })),
        connectedSync: () => true,
        withheldReason: () => undefined,
        pinnedAccount: () => undefined,
        markSelected: () => {},
      },
      quota: { latest: () => snapshot(AT, rowsAt(deviceId)) },
      flagshipAccountId: () => input.firstmate ?? null,
      decisions,
      placedWork,
      accountModels: () =>
        accounts.map((account) => ({
          accountId: account.id,
          models: input.models.filter((model) => model.provider === account.providerId),
        })),
      now: () => AT,
    });
  };
  const changed = vi.fn();
  const scores = new AccountScores({
    selectors: {
      at: selectorAt as never,
      facts: ((deviceId: string | null) => ({ quota: snapshot(AT, rowsAt(deviceId)) })) as never,
    },
    placedWork,
    computers: () => (input.there ?? []).map(({ deviceId, inReach }) => ({ deviceId, inReach })),
    placements: () => placed.map((ref) => ({ ref })),
    modelFor: async (deviceId, shape) => {
      const rows = rowsAt(deviceId);
      const choice = new Router({
        settings: new SettingsStore(db),
        decisions,
        placedWork,
        quota: {
          latestModels: () => buildModelsCatalog(placed, rows, new Date(AT).toISOString(), AT),
          latest: () => snapshot(AT, rows),
        } as QuotaService,
        availableModels: () => placed,
      }).preview("", shape, { placed: placedWork.data(rows) }).result.choice;
      return choice ? `${choice.provider}/${choice.id}` : undefined;
    },
    changed,
    now: () => AT,
  });
  return {
    changed,
    scores,
    selector: selectorAt(null),
    tasks,
    /** A task routed an hour before the readings, on `accountId`. */
    task: (id: string, model: typeof OPUS, accountId: string, status: "running" | "idle") => {
      vi.setSystemTime(READ_AT - 3_600_000);
      seedTask(tasks, { id, title: id, status, accountId, createdAt: AT - DAY });
      decisions.recordRouting({
        taskId: id,
        provider: model.provider,
        model: model.id,
        bucket: "medium",
        served: "medium",
        rule: "R4",
        reasons: [],
        facts: { kind: "routing-candidates", candidates: [], accountId },
      });
      vi.setSystemTime(AT);
    },
    /** Every account's score once a change has settled, by account. */
    settled: async (): Promise<Record<string, AccountScore>> => {
      scores.landed(snapshot(AT, []));
      await vi.advanceTimersByTimeAsync(600);
      // Each computer is scored on a turn of the one line `takeOwnTurn` keeps, so a turn asked for here follows it.
      for (const _ of input.there ?? []) await takeOwnTurn();
      return Object.fromEntries(
        (scores.lay(snapshot(AT, []))?.accountScores ?? []).map((score) => [
          score.accountId,
          score,
        ]),
      );
    },
  };
}

beforeEach(() => {
  // The turns `takeOwnTurn` hands out are the event loop's own.
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(AT);
});
afterEach(() => vi.useRealTimers());

// The ask: "design an indicator for a scoring indicator each is getting", and "make sure it
// considers allocated task". The score is what an account is picked by, and "next" the pick.
describe("each account's score", () => {
  it("marks next the account a new task then starts on, and gives each its own score", async () => {
    const w = world({
      rows: [claude("later", { week: 60, days: 3 }), claude("sooner", { week: 18, days: 0.297 })],
      models: [OPUS],
    });
    const scores = await w.settled();
    // 18 / (0.297 / 7 x 100) x 10, and 60 / (3 / 7 x 100) x 1.8.
    expect(scores.sooner).toMatchObject({ next: true, windowId: "seven_day", tasks: 0 });
    expect(scores.sooner?.score).toBeCloseTo(42.42, 2);
    expect(scores.later?.score).toBeCloseTo(2.52, 2);
    expect(scores.later?.next).toBeUndefined();
    expect(await w.selector.selectForSpawn("new", OPUS.provider, { model: OPUS.id })).toBe(
      "sooner",
    );
  });

  it("counts running tasks and never resting ones, and moves next as they fill an account", async () => {
    const grok = { ...row("grok", "grok", 4), measuredAt: READ_AT };
    const codex = { ...row("codex", "codex", 84), measuredAt: READ_AT };
    const w = world({ rows: [grok, codex], models: [GROK, CODEX] });
    w.task("resting", GROK, "grok", "idle");
    const before = await w.settled();
    expect(before.grok).toMatchObject({ next: true, tasks: 0, points: 0 });
    // Grok's points are worth 0.333 each and Codex scores 1.13, so one task's point passes next on.
    w.task("running", GROK, "grok", "running");
    const after = await w.settled();
    expect(after.grok).toMatchObject({ tasks: 1, points: 1 });
    expect(after.grok?.score).toBeCloseTo(3 * 0.333, 1);
    expect(after.grok?.next).toBeUndefined();
    expect(after.codex?.next).toBe(true);
  });

  it("reads the scores again when a task starts, and sends pages only a change they show", async () => {
    const w = world({ rows: [claude("c1", { week: 18, days: 0.297 })], models: [OPUS] });
    await w.settled();
    expect(w.changed).toHaveBeenCalledTimes(1);
    w.scores.tasksMoved();
    await vi.advanceTimersByTimeAsync(600);
    expect(w.changed).toHaveBeenCalledTimes(1);
    w.task("one", OPUS, "c1", "running");
    w.scores.tasksMoved();
    await vi.advanceTimersByTimeAsync(600);
    expect(w.changed).toHaveBeenCalledTimes(2);
    expect(w.scores.lay(snapshot(AT, []))?.accountScores?.[0]).toMatchObject({ tasks: 1 });
  });

  it("holds an account near the first mate's reserve: no score and never next, though it would rank first", async () => {
    const rows = [
      claude("firstmate", { week: 15, days: 0.5 }),
      claude("other", { week: 60, days: 6 }),
    ];
    const scores = await world({ rows, models: [OPUS], firstmate: "firstmate" }).settled();
    expect(scores.firstmate).toMatchObject({ keptForFirstMate: true });
    expect(scores.firstmate?.score).toBeUndefined();
    expect(scores.firstmate?.next).toBeUndefined();
    expect(scores.other?.next).toBe(true);
  });

  it("gives the first mate's account its score and next while no other can take work", async () => {
    const scores = await world({
      rows: [claude("firstmate", { week: 15, days: 0.5 })],
      models: [OPUS],
      firstmate: "firstmate",
    }).settled();
    expect(scores.firstmate?.keptForFirstMate).toBeUndefined();
    expect(scores.firstmate).toMatchObject({ next: true });
    expect(scores.firstmate?.score).toBeGreaterThan(0);
  });

  it("scores a used-up week or five hours 0 and names it, with nobody next when nothing has room", async () => {
    const scores = await world({
      rows: [
        claude("week", { week: 0, days: 3 }),
        claude("session", { week: 60, days: 3, session: 0 }),
      ],
      models: [OPUS],
    }).settled();
    expect(scores.week).toMatchObject({ score: 0, spent: true, windowId: "seven_day" });
    expect(scores.session).toMatchObject({ score: 0, spent: true, windowId: "five_hour" });
    expect(Object.values(scores).filter((score) => score.next)).toEqual([]);
  });

  it("gives an account with no reading no score", async () => {
    const scores = await world({
      rows: [claude("read", { week: 60, days: 3 })],
      unread: [{ id: "unread", providerId: OPUS.provider }],
      models: [OPUS],
    }).settled();
    expect(scores.unread).toEqual({ accountId: "unread", tasks: 0, points: 0 });
    expect(scores.read?.next).toBe(true);
  });

  it("names a model's own allowance when it scores apart, and says when no level uses that model", async () => {
    const rows = [claude("c1", { week: 60, days: 3, fable: 20 })];
    const both = await world({ rows, models: [OPUS, FABLE] }).settled();
    // Fable's 20% is a third of the week's 60%.
    expect(both.c1?.score).toBeCloseTo(2.52, 2);
    expect(both.c1?.others).toEqual([{ windowId: "model:fable", score: expect.closeTo(0.84, 2) }]);
    const opusOnly = await world({ rows, models: [OPUS, FABLE], placed: [OPUS] }).settled();
    expect(opusOnly.c1?.others).toEqual([
      { windowId: "model:fable", score: expect.closeTo(0.84, 2), namedOnly: true },
    ]);
  });

  it("scores an account no level uses quietly, never next", async () => {
    const scores = await world({
      rows: [claude("c1", { week: 60, days: 3 }), { ...row("grok", "grok"), measuredAt: READ_AT }],
      models: [OPUS, GROK],
      placed: [OPUS],
    }).settled();
    expect(scores.grok).toMatchObject({ namedOnly: true });
    expect(scores.grok?.score).toBeGreaterThan(0);
    expect(scores.grok?.next).toBeUndefined();
  });

  it("scores each computer's accounts apart, with next only where a task could start now", async () => {
    const scores = await world({
      rows: [claude("home", { week: 60, days: 3 })],
      models: [OPUS],
      there: [
        { deviceId: "mini", inReach: true, rows: [claude("mini", { week: 60, days: 3 })] },
        { deviceId: "away", inReach: false, rows: [claude("away", { week: 60, days: 3 })] },
      ],
    }).settled();
    expect(scores.home).toMatchObject({ next: true });
    expect(scores.home?.deviceId).toBeUndefined();
    expect(scores.mini).toMatchObject({ next: true, deviceId: "mini" });
    expect(scores.away).toMatchObject({ deviceId: "away" });
    expect(scores.away?.score).toBeGreaterThan(0);
    expect(scores.away?.next).toBeUndefined();
  });
});
