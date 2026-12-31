import type { QuotaBudget } from "@shared/budget";
import type { CatalogModelView, QuotaProviderView, QuotaWindowView } from "@shared/quota";
import {
  allowanceSpent,
  classifyProviderWindows,
  compareBandRank,
  isSessionWindow,
  type SpendBand,
  spendBand,
  windowSignals,
} from "@shared/quotaSignals";
import { accountOnKey } from "../placed/accountKeys";
import {
  allowanceRowProviderOf,
  effectiveFromProvider,
  limitingResetOf,
  routingRow,
  scopeAppliesToModel,
} from "../quota/catalog";
import type { AppDatabase } from "../storage/db";
import { prepared } from "../storage/statements";

/** What an account's reading set aside for active tasks, saved with each routing decision. */
export type ChargeFact = {
  accountId: string;
  measuredAt: number;
  /** The computer the charge was read on; "all" since active tasks are counted on every computer. */
  source: string;
  baseSpendPriority?: number;
  /** How many active tasks the points stand for; absent on a decision saved before fixed costs. */
  activeTasks?: number;
  windows: {
    id: string;
    points: number;
    /** Only on a decision saved while prices were learned. */
    pointsPerDollar?: number;
    percentRemaining?: number;
    resetsAtMs?: number;
  }[];
};
/**
 * A catalog model ranked for crew routing, with the account whose reading
 * ranked it: `band` from that unadjusted reading (INF-1714), `rawSpendPriority`
 * the score before active tasks' costs are set aside, and when and until when the reading holds.
 */
export type RankedModel = CatalogModelView & {
  charge?: ChargeFact;
  band?: SpendBand;
  rawSpendPriority?: number;
  accountId?: string;
  measuredAt?: number;
  resetsAtMs?: number;
  /** The ranking reading is a held Claude row's last one (`routingRow`), measured then. */
  heldReadingAt?: number;
  /** The ranking reading is a spending budget's (docs/quota.md, "A spending budget"). */
  budget?: QuotaBudget;
};
/** An unclosed task that is running (or its session is opening) or was routed after the oldest reading ranked here. */
type ActiveTask = {
  id: string;
  /** The account its session is bound to, and the one its newest routing named. */
  account: string | null;
  routed: string | null;
  provider: string;
  model: string;
  at: number;
  running: 0 | 1;
};
/**
 * The active tasks and readings one routing evaluation scores every account
 * against, read once, so its models and accounts are ranked on the same facts.
 */
export type PlacedWorkData = {
  work: ActiveTask[];
  readings?: QuotaProviderView[];
};

const FABLE_SCOPE = "model:fable";
/**
 * Percentage points one active task sets aside, rounded from what finished
 * tasks took off each allowance in fourteen days of a real record (INF-1245;
 * docs/routing.md, "Active tasks in the ranking"). The session costs are an
 * untested guess: no finished task's share of a five-hour window was measured.
 */
const TASK_POINTS = {
  session: { fable: 6, other: 2 },
  claude: { fableOwnWindow: 4.5, fable: 1.5, other: 0.5 },
  otherProvider: 1,
} as const;
/** The first mate's reserve counts work twice over, since a task can cost well above the average. */
const RESERVE_MARGIN = 2;

function taskPoints(provider: string, window: QuotaWindowView, model: string | undefined): number {
  const fable = model !== undefined && scopeAppliesToModel(FABLE_SCOPE, model);
  if (isSessionWindow(window)) return fable ? TASK_POINTS.session.fable : TASK_POINTS.session.other;
  if (provider !== "claude") return TASK_POINTS.otherProvider;
  if (!fable) return TASK_POINTS.claude.other;
  return classifyProviderWindows(provider, [window]).scoped.size > 0
    ? TASK_POINTS.claude.fableOwnWindow
    : TASK_POINTS.claude.fable;
}

/**
 * Each task's newest route, found once per task before any row is read. Asking
 * for the newest again at every route of a task costs the square of that
 * task's routes: one task routed 6,800 times made the read take seconds, long
 * enough that what each computer had said was too old to place work by.
 */
// i18n-exempt: SQL, never shown to a person
const NEWEST_ROUTES = `(SELECT MAX(id) AS id FROM decisions WHERE kind = 'routing' GROUP BY task_id) newest
      CROSS JOIN decisions d ON d.id = newest.id
      JOIN tasks t ON t.id = d.task_id`;

/** Every open task's newest route onto a model, while the task runs or where that route came after a time. */
// i18n-exempt: SQL, never shown to a person
export const ACTIVE_WORK_SQL = `SELECT t.id, x.account_id AS account, json_extract(d.facts_json, '$.accountId') AS routed,
      d.provider, d.model, d.at, t.activity IN ('starting', 'running') AS running
      FROM ${NEWEST_ROUTES}
      LEFT JOIN task_execution x ON x.task_id = t.id
      WHERE t.closed_at IS NULL AND d.model IS NOT NULL AND (t.activity IN ('starting', 'running') OR d.at > ?)`;

/** Whether a task on `model` draws on `window`: a model's own window counts only its model's tasks. */
function drawsOn(provider: string, window: QuotaWindowView, model: string): boolean {
  const { scoped } = classifyProviderWindows(provider, [window]);
  return scoped.size === 0 || [...scoped.keys()].some((scope) => scopeAppliesToModel(scope, model));
}

/**
 * Ranks an account by what its reading leaves once each active task has a
 * small fixed cost set aside; only ranking and the first mate's reserve read
 * it, never the meter. A resting task sets nothing aside.
 */
export class PlacedWorkScores {
  /** Each Claude account's sign-in, by account id, so one sign-in's accounts on several computers pool. */
  private readonly logins = new Map<string, string>();
  constructor(private readonly db: AppDatabase) {}

  /** Takes the sign-ins a computer's allowance reading names. */
  observe(rows: readonly QuotaProviderView[]): void {
    for (const row of rows)
      if (row.provider === "claude" && row.accountId && row.account)
        this.logins.set(row.accountId, row.account);
  }

  /** The active tasks to score `readings` against; one evaluation reads them once. */
  data(readings: QuotaProviderView[], now = Date.now()): PlacedWorkData {
    this.observe(readings);
    const measured = readings.flatMap((row) => routingRow(row, now)?.measuredAt ?? []);
    // Undated readings count running tasks alone: nothing says what was placed since.
    const oldest = measured.length > 0 ? Math.min(...measured) : Number.MAX_SAFE_INTEGER;
    const work = prepared(this.db, ACTIVE_WORK_SQL).all(oldest) as ActiveTask[];
    return { work, readings };
  }

  /** The Claude sign-in a task draws on: its bound account's when that is a Claude one, else its routing's. */
  private claudeLoginOf(task: ActiveTask): string | undefined {
    const ids = [task.account, task.routed].flatMap((key) =>
      key ? accountOnKey(key).accountId : [],
    );
    const known = ids.find((id) => this.logins.has(id));
    return known ? this.logins.get(known) : ids[0];
  }

  /** The active tasks drawing on the account `row` reads, all but `placing`, the task being placed. */
  private activeOn(
    row: QuotaProviderView,
    data: PlacedWorkData,
    placing: string | undefined,
  ): ActiveTask[] {
    // Only a Claude reading says whose sign-in it is; other providers' accounts pool.
    const login =
      row.provider === "claude"
        ? (row.account ?? this.logins.get(row.accountId ?? "") ?? row.accountId)
        : undefined;
    return data.work.filter(
      (task) =>
        // Its routing row is already saved when its account is picked, and it is counted as the new task.
        task.id !== placing &&
        allowanceRowProviderOf(task.provider) === row.provider &&
        (task.running === 1 || (row.measuredAt !== undefined && task.at > row.measuredAt)) &&
        (row.provider !== "claude" || this.claudeLoginOf(task) === login),
    );
  }

  /** `placing` names the task the account is picked for, which is never counted as set aside. */
  score(
    row: QuotaProviderView,
    now: number,
    model: string | undefined,
    data: PlacedWorkData,
    placing?: string,
  ): {
    spendPriority?: number;
    /** The window that score came from (`ScopeSignals.decidingWindowId`). */
    decidingWindowId?: string;
    /** What the first mate's reserve counts as left once this task too is placed, read by it alone. */
    adjustedPercentRemaining?: number;
    lastsThroughReset?: boolean;
    charge?: ChargeFact;
    band: SpendBand;
  } {
    const original = effectiveFromProvider(row, now, model);
    // The band is the unadjusted reading's: a charge never moves it (INF-1714).
    const band = spendBand(original);
    if (!routingRow(row, now) || !row.accountId) return { ...original, band };
    const tasks = this.activeOn(row, data, placing);
    const points = row.windows.map((window) =>
      tasks
        .filter((task) => drawsOn(row.provider, window, task.model))
        .reduce((sum, task) => sum + taskPoints(row.provider, window, task.model), 0),
    );
    const less = (take: (window: QuotaWindowView, index: number) => number) =>
      effectiveFromProvider(
        {
          ...row,
          windows: row.windows.map((window, index) =>
            window.percentRemaining === undefined
              ? window
              : { ...window, percentRemaining: window.percentRemaining - take(window, index) },
          ),
        },
        now,
        model,
      );
    const adjusted = less((window, index) => {
      // A window not yet started has no reset to pace by: anything taken off
      // its 100% would read as a missing reset and leave the account unranked.
      if (windowSignals(window, now).kind === "untriggered") return 0;
      return Math.min(points[index] ?? 0, Math.max(0, window.percentRemaining ?? 0));
    });
    const reserve = less(
      (window, index) =>
        RESERVE_MARGIN * ((points[index] ?? 0) + taskPoints(row.provider, window, model)),
    );
    return {
      ...(adjusted.spendPriority !== undefined ? { spendPriority: adjusted.spendPriority } : {}),
      ...(adjusted.decidingWindowId !== undefined
        ? { decidingWindowId: adjusted.decidingWindowId }
        : {}),
      ...(reserve.effectivePercentRemaining !== undefined
        ? { adjustedPercentRemaining: reserve.effectivePercentRemaining }
        : {}),
      // Active tasks count toward the runway too: they can bring a window's
      // projected exhaustion before its reset, which the record keeps, while
      // the band stays the unadjusted reading's.
      ...(adjusted.lastsThroughReset !== undefined
        ? { lastsThroughReset: adjusted.lastsThroughReset }
        : {}),
      band,
      charge: {
        accountId: row.accountId,
        measuredAt: row.measuredAt ?? now,
        source: "all",
        ...(original.spendPriority !== undefined
          ? { baseSpendPriority: original.spendPriority }
          : {}),
        activeTasks: tasks.length,
        windows: row.windows.map((window, index) => ({
          id: window.id,
          points: points[index] ?? 0,
          ...(window.percentRemaining !== undefined
            ? { percentRemaining: window.percentRemaining }
            : {}),
          ...(window.resetsAtMs !== undefined ? { resetsAtMs: window.resetsAtMs } : {}),
        })),
      },
    };
  }

  /**
   * Each model's crew ranking facts from one account's reading: the account
   * `bound` names for it - the one that will serve it, so the model is
   * ranked by the account it runs on, and left unranked when that account
   * has no reading - else, when it names none, the best account by the crew
   * bands. `bound` is handed the tasks read for this evaluation, so naming
   * the account reads them no second time. `placing` is `score`'s.
   */
  catalog(
    catalog: CatalogModelView[],
    rows: QuotaProviderView[],
    now: number,
    bound: ((model: CatalogModelView, data: PlacedWorkData) => string | undefined) | undefined,
    data: PlacedWorkData,
    placing?: string,
  ): RankedModel[] {
    return catalog.map((model) => {
      const candidates = rows
        .filter((row) => row.provider === model.provider)
        .map((row) => ({
          row,
          raw: effectiveFromProvider(row, now, model.id),
          score: this.score(row, now, model.id, data, placing),
        }))
        .filter((c) => c.raw.effectivePercentRemaining !== undefined);
      candidates.sort((a, b) => {
        // A spent allowance comes after one that keeps going on credits.
        const spent = Number(allowanceSpent(a.raw)) - Number(allowanceSpent(b.raw));
        if (spent !== 0) return spent;
        const order = compareBandRank({ ...a.raw, ...a.score }, { ...b.raw, ...b.score });
        if (order !== 0) return order;
        return (b.raw.effectivePercentRemaining ?? -1) - (a.raw.effectivePercentRemaining ?? -1);
      });
      // The account that would serve it ranks it; one with no reading of its
      // own leaves its allowance unknown, never borrowing a sibling's.
      // Readings that name no account are read as before.
      const named = candidates.some((c) => c.row.accountId !== undefined);
      const boundId = named ? bound?.(model, data) : undefined;
      const best = boundId ? candidates.find((c) => c.row.accountId === boundId) : candidates[0];
      // A named account with no reading clears what the catalog carried,
      // which is the provider's whole reading, a spent sibling's included.
      if (!best)
        return boundId ? { provider: model.provider, id: model.id, label: model.label } : model;
      const resetsAtMs = limitingResetOf(best.row, now, model.id);
      const measuredAt = best.score.charge?.measuredAt ?? best.row.measuredAt;
      // Whether it keeps going on credits is the serving account's reading.
      const { onCredits: _catalog, ...base } = model;
      // Which window decided is only shown for an account, never recorded with a route.
      const { decidingWindowId: _deciding, ...facts } = { ...best.raw, ...best.score };
      return {
        ...base,
        ...facts,
        ...(best.raw.spendPriority !== undefined
          ? { rawSpendPriority: best.raw.spendPriority }
          : {}),
        ...(best.row.accountId ? { accountId: best.row.accountId } : {}),
        ...(best.row.budget ? { budget: best.row.budget } : {}),
        ...(measuredAt !== undefined ? { measuredAt } : {}),
        ...(resetsAtMs !== undefined ? { resetsAtMs } : {}),
      };
    });
  }
}
