import { type AccountScore, shownScore } from "@shared/accountScores";
import { parseOfferingKey } from "@shared/modelSlots";
import type { QuotaSnapshotView } from "@shared/quota";
import type { WorkShape } from "@shared/routingPolicy";
import { takeOwnTurn } from "../ownTurns";
import type { AccountStanding, ModelStanding } from "../routing/accountRouter";
import type { PlacedWorkScores } from "../routing/placedWork";
import type { AccountSelectors } from "./accountChoice";

/** An ordinary new task: the first mate asks for medium when nothing about the work says more or less. */
const ORDINARY_TASK: WorkShape = { kind: "unclear", intelligence: "medium" };
/** Task changes arrive in bursts, such as a start's several writes, and one read answers them all. */
const SETTLE_MS = 500;
/** A score rises by itself as a reset nears, so a page that asks later than this starts a new read. */
const FRESH_MS = 60_000;

export type AccountScoresOptions = {
  selectors: Pick<AccountSelectors, "at" | "facts">;
  placedWork: Pick<PlacedWorkScores, "data">;
  /** Every computer that runs work, and whether a task could start on it now. */
  computers: () => { deviceId: string; inReach: boolean }[];
  /** The models people placed at a level (`ModelSlots.placements`). */
  placements: () => readonly { ref: { provider: string; id: string } }[];
  /** The model work of this shape would route to there now, recording nothing (`TaskPlacement.ladderChoice`); null is the home. */
  modelFor: (deviceId: string | null, shape: WorkShape) => Promise<string | undefined>;
  /** What is shown of the scores changed, so open pages are sent the last reading with them. */
  changed: (snapshot: QuotaSnapshotView) => void;
  now: () => number;
};

/**
 * The one owner of what Settings says about each account's score
 * (docs/quota.md, "An account's score"). It never ranks: every number, held
 * account and "next" is what `AccountSelector` and the router would act on
 * for a new task at that moment, read again when a task is placed, starts,
 * rests or finishes, when a reading lands and when sign-ins or levels change.
 */
export class AccountScores {
  private scores: AccountScore[] = [];
  /** The last reading that landed, which a change of the scores alone is sent with. */
  private snapshot: QuotaSnapshotView | undefined;
  private shown = "[]";
  private readAt = Number.NEGATIVE_INFINITY;
  private stale = true;
  /** The active tasks the scores were read with, so a task change that moves none of them reads nothing. */
  private work = "";
  private reading: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private disposed = false;

  constructor(private readonly options: AccountScoresOptions) {}

  /** The snapshot with the last scores read laid on. */
  lay<T extends QuotaSnapshotView | null | undefined>(snapshot: T): T {
    return snapshot ? { ...snapshot, accountScores: this.scores } : snapshot;
  }

  /**
   * `lay` for a page that asks. It never waits: when something moved since
   * the last read, or that read is old, a new one starts and what it changes
   * is sent to every open page.
   */
  asked<T extends QuotaSnapshotView | null | undefined>(snapshot: T): T {
    if (this.stale || this.options.now() - this.readAt >= FRESH_MS) void this.read();
    return this.lay(snapshot);
  }

  /** A new reading: it goes out with the last scores, and they are read again. */
  landed(snapshot: QuotaSnapshotView): QuotaSnapshotView {
    this.snapshot = snapshot;
    this.moved();
    return this.lay(snapshot);
  }

  /** A sign-in, a level or a computer's reading changed. */
  moved(): void {
    this.stale = true;
    this.settle();
  }

  /** The task record changed. */
  tasksMoved(): void {
    this.settle();
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
  }

  private settle(): void {
    if (this.timer || this.disposed) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.read(() => this.stale || this.activeTasks() !== this.work);
    }, SETTLE_MS);
    this.timer.unref();
  }

  /**
   * Reads every computer's scores; a second ask while one runs waits for it
   * and reads once more. A failed read keeps the last scores.
   */
  private async read(moved: () => boolean = () => true): Promise<void> {
    if (this.reading) await this.reading;
    // Cleared in a step of its own: a read that finds nothing moved ends before this assignment does.
    this.reading ??= this.readIf(moved).finally(() => {
      this.reading = undefined;
    });
    await this.reading;
  }

  private async readIf(moved: () => boolean): Promise<void> {
    try {
      if (moved()) await this.readAll();
    } catch (error) {
      console.warn(`[quota] could not score the accounts: ${String(error)}`);
    }
  }

  private async readAll(): Promise<void> {
    if (this.disposed) return;
    this.stale = false;
    this.work = this.activeTasks();
    const scores = await this.on(null, true);
    for (const { deviceId, inReach } of this.options.computers()) {
      // Each computer's accounts are scored on a turn of their own, so the
      // app's main thread is never held for all of them at once.
      await takeOwnTurn();
      scores.push(...(await this.on(deviceId, inReach)));
    }
    if (this.disposed) return;
    this.scores = scores;
    this.readAt = this.options.now();
    const shown = shownKey(scores);
    if (shown === this.shown) return;
    this.shown = shown;
    if (this.snapshot) this.options.changed(this.lay(this.snapshot));
  }

  private async on(deviceId: string | null, takesWork: boolean): Promise<AccountScore[]> {
    const next = takesWork ? await this.nextOn(deviceId) : undefined;
    return this.options.selectors
      .at(deviceId)
      .standings(this.options.placements().map(({ ref }) => ref))
      .map((standing) => accountScore(standing, deviceId, standing.accountId === next));
  }

  /** The account a new ordinary task there would bind, by the pick itself. */
  private async nextOn(deviceId: string | null): Promise<string | undefined> {
    const choice = await this.options.modelFor(deviceId, ORDINARY_TASK);
    return choice
      ? this.options.selectors.at(deviceId).nextFor(parseOfferingKey(choice))
      : undefined;
  }

  private activeTasks(): string {
    const readings = [
      null,
      ...this.options.computers().map((computer) => computer.deviceId),
    ].flatMap((id) => this.options.selectors.facts(id)?.quota?.providers ?? []);
    return JSON.stringify(this.options.placedWork.data(readings, this.options.now()).work);
  }
}

/** One account's score from where each of its models stands. */
export function accountScore(
  { accountId, models }: AccountStanding,
  deviceId: string | null,
  next: boolean,
): AccountScore {
  const placed = models.filter((model) => model.placed);
  const ranked = [...(placed.length > 0 ? placed : models)].sort(highestFirst);
  const open = ranked.filter((model) => !model.keptForFirstMate);
  // The account the pick lands on is not held back, whatever its reserve says.
  const kept = !next && open.length === 0 && ranked.some((model) => model.read);
  const top = (next ? ranked : open)[0];
  const others = kept
    ? []
    : models.flatMap((model) =>
        model === top ||
        model.ownWindowId === undefined ||
        model.score === undefined ||
        model.keptForFirstMate ||
        (top?.score !== undefined && sameShown(model.score, top.score))
          ? []
          : [
              {
                windowId: model.ownWindowId,
                score: model.score,
                ...(model.placed ? {} : { namedOnly: true as const }),
              },
            ],
      );
  const counted = top ?? ranked[0];
  return {
    ...(deviceId === null ? {} : { deviceId }),
    accountId,
    ...(top?.score !== undefined ? { score: top.score } : {}),
    ...(next ? { next: true as const } : {}),
    ...(kept ? { keptForFirstMate: true as const } : {}),
    ...(top?.spent ? { spent: true as const } : {}),
    ...(placed.length > 0 ? {} : { namedOnly: true as const }),
    ...(top?.windowId !== undefined ? { windowId: top.windowId } : {}),
    tasks: counted?.tasks ?? 0,
    points: counted?.points ?? 0,
    ...(others.length > 0 ? { others } : {}),
  };
}

function highestFirst(a: ModelStanding, b: ModelStanding): number {
  return (b.score ?? -1) - (a.score ?? -1);
}

function sameShown(a: number, b: number): boolean {
  return shownScore(a).value === shownScore(b).value;
}

/** What a page draws of the scores: a change smaller than the drawn digits sends nothing. */
function shownKey(scores: readonly AccountScore[]): string {
  return JSON.stringify(scores, (key, value) =>
    key === "score" && typeof value === "number" ? shownScore(value).value : value,
  );
}
