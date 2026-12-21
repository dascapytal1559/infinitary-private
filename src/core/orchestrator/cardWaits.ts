import {
  type Card,
  type CardWaitOn,
  type CardWaitsFor,
  mergeEffectOf,
  settleEffectOf,
  waitsForWork,
} from "@shared/cards";
import type { InboxRow } from "../storage/inboxStore";
import type { TaskRecord } from "../storage/taskRecords";
import { TaskService } from "../tasks/taskService";
import { keyOrId } from "../tasks/taskWriter";
import type { CardAuthorRef } from "./cardStackTypes";
import type { TypedWake } from "./wakes";

/** The card's author as the supervisor reaches it. */
export type WaitAuthor = {
  /** Give the card's author a turn; false when no turn can be asked for. */
  wake(card: Card, wake: TypedWake): boolean;
  /** The wake's row while the author's lane still holds it, handed to a turn or not. */
  wakeRow(card: Card): InboxRow | undefined;
  /** Whether a turn of the card's author is running now. */
  busy(card: Card): boolean;
  /** Whether the author's lane is held, so no turn will come by itself. */
  held(card: Card): boolean;
};

/** What the wait owner asks of the card service that composes it. */
type CardWaitsHost = {
  now: () => number;
  tasks: TaskService;
  cards: ReadonlyMap<string, Card>;
  /** Save what a waiting card waits for now, in the stack's one write path. */
  save(card: Card, waitsFor: CardWaitsFor): void;
  /** Whether the turn that wrote the card's answer is still running. */
  answering(card: Card): boolean;
  /** Return a waiting card to the captain. */
  release(card: Card): void;
  author?: WaitAuthor;
};

/** What an author's line asked a card to wait for, checked and ready to save. */
export type CheckedWait = { on: CardWaitOn[] } | { refusal: string };

/**
 * Cards that wait for work their author named (docs/card-threads.md, "A
 * card that waits for work"; the captain's "it's no longer under my
 * decision. It's now kind of waiting for the workers"). It checks what a
 * line names, watches those tasks and cards end, and gives the author one
 * turn before the card returns. `CardService` composes it and stays the one
 * writer of `Card.awaiting`.
 *
 * Nothing here is timed: a wait whose author cannot take that turn - its
 * wake failed, was set aside or never got a lane - returns the card at the
 * next pass, so a lost turn never loses a card.
 */
export class CardWaits {
  private lookQueued = false;
  private readonly unsubscribe: () => void;

  constructor(private readonly host: CardWaitsHost) {
    this.unsubscribe = host.tasks.onChange(() => this.lookSoon());
  }

  dispose(): void {
    this.unsubscribe();
  }

  /**
   * What a line's `waits_on` names, or why it may not. Typed facts only:
   * whether the card should wait is its author's judgment.
   */
  check(card: Card, refs: readonly string[]): CheckedWait {
    const never = this.neverWaits(card);
    if (never) return { refusal: never };
    const named = [...new Set(refs.map((ref) => ref.trim()).filter(Boolean))];
    // i18n-exempt: refusals served only to the author's model
    if (named.length === 0)
      return { refusal: "waits_on names at least one open task key or card id." };
    const on = new Map<string, CardWaitOn>();
    for (const ref of named) {
      const found = this.resolve(card, ref);
      if ("refusal" in found) return found;
      if (!("own" in found && found.own) && this.reaches(found, card, new Set()))
        return {
          // i18n-exempt: a refusal served only to the author's model
          refusal: `${ref} already waits for this card, so each would wait for the other. Name the work that must finish first, or write the line without waits_on.`,
        };
      on.set(`${found.kind}:${found.id}`, found);
    }
    return { on: [...on.values()] };
  }

  /** Why a card of this kind never waits for work, whatever its author names. */
  neverWaits(card: Card): string | undefined {
    // i18n-exempt: refusals served only to the author's model
    if (card.author === "host")
      return "waits_on goes on a card you or a crewmate wrote; the app's own cards leave by themselves. Write the line without it.";
    if (card.actions.some((action) => mergeEffectOf(action) || settleEffectOf(action)))
      // i18n-exempt: a refusal served only to the author's model
      return "a merge card never waits: its checks and holds already say what it needs. Write the line without waits_on, or withdraw the card and show it again once the work is done.";
    return undefined;
  }

  private resolve(card: Card, ref: string): CardWaitOn | { refusal: string } {
    const task = this.host.tasks.resolve(ref);
    if (task) {
      if (TaskService.isClosed(task))
        return {
          // i18n-exempt: a refusal served only to the author's model
          refusal: `task ${ref} is closed, so there is nothing to wait for. Name an open task or card, or write the line without waits_on and the card returns now.`,
        };
      const own = card.author === "crewmate" && card.taskId === task.id;
      return {
        kind: "task",
        id: task.id,
        label: keyOrId(task),
        ...(own ? { own: true as const } : {}),
      };
    }
    const other = this.host.cards.get(ref);
    if (other) return { kind: "card", id: other.id, label: this.cardLabel(other) };
    return {
      // i18n-exempt: a refusal served only to the author's model
      refusal: `${ref} names no open task or card. Name an open task by its key, or an open card by its full id.`,
    };
  }

  /** A card by its task's key where it has one, which the captain knows it by. */
  private cardLabel(card: Card): string {
    const task = card.taskId ? this.host.tasks.get(card.taskId) : undefined;
    return task?.key || card.title;
  }

  /**
   * Whether `on` can end only after `card` is answered: through what its own
   * cards wait for, what its task waits for and its open parts.
   */
  private reaches(on: CardWaitOn, card: Card, seen: Set<string>): boolean {
    const step = `${on.kind}:${on.id}`;
    if (seen.has(step)) return false;
    seen.add(step);
    if (on.kind === "card") {
      if (on.id === card.id) return true;
      const other = this.host.cards.get(on.id);
      return other !== undefined && waitsForWork(other)
        ? other.waitsFor.on.some((next) => this.reaches(next, card, seen))
        : false;
    }
    const { tasks } = this.host;
    const filed = tasks.capture.openCardTaskFor(card.id)?.id;
    if (on.id === filed || (card.author === "crewmate" && on.id === card.taskId)) return true;
    const next: CardWaitOn[] = [
      ...tasks.graph.waitingOn(on.id),
      ...tasks.graph.children(on.id).filter((part) => !TaskService.isClosed(part)),
    ].map((task) => ({ kind: "task", id: task.id, label: task.key }));
    for (const other of this.waiting()) {
      const its =
        (other.author === "crewmate" && other.taskId === on.id) ||
        tasks.capture.openCardTaskFor(other.id)?.id === on.id;
      if (its) next.push({ kind: "card", id: other.id, label: "" });
    }
    return next.some((entry) => this.reaches(entry, card, seen));
  }

  private waiting(): (Card & { waitsFor: CardWaitsFor })[] {
    return [...this.host.cards.values()].filter(waitsForWork);
  }

  /**
   * Something a card may wait for changed: look once the write that changed
   * it has finished, since ending a wait writes cards and wakes authors.
   */
  lookSoon(): void {
    if (this.lookQueued || this.waiting().length === 0) return;
    this.lookQueued = true;
    queueMicrotask(() => {
      this.lookQueued = false;
      this.look();
    });
  }

  private look(): void {
    for (const card of this.waiting()) {
      if (card.waitsFor.over !== undefined) continue;
      if (this.settle(card, this.standing(card)) !== "over") continue;
      const now = this.host.cards.get(card.id);
      if (now && waitsForWork(now) && !this.host.author?.wake(now, waitOverWake(now)))
        this.host.release(now);
    }
  }

  /** What still holds a card's wait. A replaced task's work goes on in the task that took it over. */
  private standing(card: Card & { waitsFor: CardWaitsFor }): CardWaitOn[] {
    return card.waitsFor.on.flatMap((entry): CardWaitOn[] => {
      if (entry.kind === "card") return this.host.cards.has(entry.id) ? [entry] : [];
      const task = this.host.tasks.get(entry.id);
      if (task && !TaskService.isClosed(task)) return [entry];
      const carrier = this.host.tasks.graph.carrierOf(entry.id);
      return carrier && carrier.id !== entry.id && !TaskService.isClosed(carrier)
        ? [{ kind: "task", id: carrier.id, label: keyOrId(carrier) }]
        : [];
    });
  }

  private settle(
    card: Card & { waitsFor: CardWaitsFor },
    standing: CardWaitOn[],
  ): "over" | "waits" {
    const { waitsFor } = card;
    const [first, ...rest] = standing;
    if (!first) {
      this.host.save(card, { ...waitsFor, over: this.host.now() });
      return "over";
    }
    const moved =
      standing.length !== waitsFor.on.length ||
      standing.some((entry, index) => entry.id !== waitsFor.on[index]?.id);
    if (moved) this.host.save(card, { ...waitsFor, on: [first, ...rest] });
    return "waits";
  }

  /**
   * A task reported. A card waiting for its own task's next report ends
   * that wait here and returns as the reporting turn ends. In the turn that
   * wrote the answer only a report of work counts (`ofWork`): one that hands
   * the captain's words to the first mate, or that turn's closing words, is
   * where the wait begins.
   */
  reported(taskId: string, ofWork: boolean): void {
    for (const card of this.waiting()) {
      if (card.waitsFor.over !== undefined) continue;
      if (!ofWork && this.host.answering(card)) continue;
      const left = card.waitsFor.on.filter(
        (entry) => !(entry.kind === "task" && entry.own && entry.id === taskId),
      );
      if (left.length < card.waitsFor.on.length) this.settle(card, left);
    }
  }

  /**
   * Whether an author's close-out returns the card: its wait is over and the
   * author heard so, or never will. A turn that was already running when the
   * wait ended has not heard it, so it does not return the card early.
   */
  returnsAt(card: Card, author: CardAuthorRef): boolean {
    if (!waitsForWork(card) || card.waitsFor.over === undefined || card.author !== author.kind)
      return false;
    const row = this.host.author?.wakeRow(card);
    return !row || row.deliveredAt !== null || lost(row);
  }

  /** Return each card whose wait is over and whose author will take no turn on it. */
  sweep(): void {
    for (const card of this.waiting()) {
      if (card.waitsFor.over === undefined || this.host.author?.busy(card)) continue;
      const row = this.host.author?.wakeRow(card);
      if (row && (row.deliveredAt !== null || !(lost(row) || this.host.author?.held(card))))
        continue;
      this.host.release(card);
    }
  }

  /**
   * The app started: every turn the last run held is gone, so a wait that
   * ended, then or while the app was closed, returns its card now. `release`
   * is the start's own, since a running app's reaches parts not made yet.
   */
  restore(release: (card: Card) => void): void {
    for (const card of this.waiting()) {
      if (card.waitsFor.over === undefined && this.settle(card, this.standing(card)) === "waits")
        continue;
      const now = this.host.cards.get(card.id);
      if (now) release(now);
    }
  }

  /**
   * The waits that hold a crewmate's task, as its supervision reads them
   * beside the captain's put-offs: its own card waits for other work, and
   * the task has not moved by itself since. A wait for its own report holds
   * nothing, since that report is its work.
   */
  private holding(taskId: string): (Card & { waitsFor: CardWaitsFor })[] {
    const cards = this.waiting().filter(
      (card) => card.author === "crewmate" && card.taskId === taskId,
    );
    if (cards.length === 0) return [];
    const ids = cards.map((card) => card.id);
    const moved = this.host.tasks.ownMovedAt(taskId, ids) ?? -1;
    return cards.filter(
      ({ waitsFor }) =>
        waitsFor.over === undefined &&
        moved <= waitsFor.since &&
        waitsFor.on.some((entry) => !(entry.kind === "task" && entry.own)),
    );
  }

  holdsTask(taskId: string): boolean {
    return this.holding(taskId).length > 0;
  }

  /** The tasks a held task's cards wait to close, which count as its waits. */
  awaits(taskId: string): TaskRecord[] {
    return this.holding(taskId).flatMap(({ waitsFor }) =>
      waitsFor.on.flatMap((entry) => {
        const task =
          entry.kind === "task" && !entry.own ? this.host.tasks.get(entry.id) : undefined;
        return task ? [task] : [];
      }),
    );
  }
}

/** A wake its author's lane tried and could not finish, or set aside: the turn it asked for is lost. */
function lost(row: InboxRow): boolean {
  return (
    row.attempts > 0 ||
    row.failures > 0 ||
    row.cuts > 0 ||
    row.stuckAt !== null ||
    row.escalatedAt !== null
  );
}

function waitOverWake(card: Card & { waitsFor: CardWaitsFor }): TypedWake {
  return {
    facts: {
      kind: "card-wait-over",
      card: { id: card.id, title: card.title },
      on: card.waitsFor.on.map(({ kind, label }) => ({ kind, label })),
      message: card.waitsFor.message,
      since: card.waitsFor.since,
      to: card.author === "crewmate" ? "crewmate" : "firstmate",
    },
    // i18n-exempt: the inbox's once key, never shown
    once: `card-wait-over:${card.id}:${card.waitsFor.since}`,
  };
}
