import { cardWindowLength } from "@shared/cardSize";
import { type Card, isStoryNote, onStage } from "@shared/cards";
import { formatDateTime, formatNumber, formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { FRAME_TEMPLATE_MAX_BYTES } from "@shared/plugins/frameDocument";
import { RISK_LABELS, type RiskAssessment, riskStep, riskTone } from "@shared/risk";
import { radarPoint, riskRadarGeometry } from "@shared/riskRadar";
import { splitSettleFacts } from "@shared/settleFacts";
import type { TaskRecord } from "../storage/taskRecordTypes";
import { escapeCardText } from "./cardText";

/**
 * The Landed card (docs/card-authoring.md, "The Landed card"): the story
 * note of each change that merged on its own stays on the record, each on
 * its own task, and the stack shows one host note in their place, a line
 * for each. One Got it reads every line that was on the card when the
 * captain first saw it (`LandedCard.press`); a line that landed
 * after that waits under the accent line for the next time.
 */
export const LANDED_CARD_PREFIX = "card-landed";

/**
 * Whether a card is a Landed card. Each batch, from the card's first line
 * to its Got it or its last line leaving, goes up under an id of its own
 * (INF-861's "a card per batch"): a thread is kept by card id
 * (docs/card-threads.md), so a message the captain wrote on one batch stays
 * on that batch's past card and the next batch opens with no thread. The
 * bare prefix is the one id builds before INF-861 gave every batch, still
 * open on a saved stack until the first reconcile moves it to a batch id.
 */
export function isLandedCard(id: string): boolean {
  return id === LANDED_CARD_PREFIX || id.startsWith(`${LANDED_CARD_PREFIX}-`);
}

/**
 * Below every agent's note (15) and every decision (30, the app's own 40):
 * the card waits behind whatever needs the captain (`compareStack`).
 */
export const LANDED_CARD_PRIORITY = 10;

/** One merged change the card lists: its story note as the stage shows it, its task, and when it merged. */
export type LandedLine = { card: Card; task: TaskRecord; at: number };

/** What the Landed card reads and writes, each through the card service that owns the stack. */
export type LandedCardHost = {
  /** The open cards as the card service keeps them. */
  cards(): Iterable<Card>;
  /** A card as the stage shows it (`CardService.shown`). */
  shown(id: string): Card | undefined;
  /** The open card by id. */
  get(id: string): Card | undefined;
  task(id: string): TaskRecord | undefined;
  /** When a story note's change merged on its own, or undefined (`StoryNoteReads.landedAt`). */
  landedAt(card: Card): number | undefined;
  now(): number;
  put(card: Card, options: { revise?: boolean }): void;
  takeDown(id: string, resolution: string): void;
  /** Takes a card off the stack as read by Got it, telling its author when `acknowledge` is set. */
  read(card: Card, submission: unknown, acknowledge: boolean): void;
};

/**
 * Whether a story note is a line on the Landed card: on the stack as it
 * stands, neither put aside nor ended, and its change merged on its own. A
 * failed or dropped change, a change the captain merged and every other
 * card keep their own card.
 */
function takesLine(card: Card): boolean {
  return (
    card.author === "crewmate" &&
    isStoryNote(card) &&
    card.status === "ready" &&
    onStage(card) &&
    !card.awaiting &&
    !card.minimized &&
    !card.ended
  );
}

/** Crew-started upkeep: work the captain did not ask for (`shape.internal_step`). */
function upkeep(line: LandedLine): boolean {
  return line.task.shape?.internal_step === true;
}

/**
 * The Landed card's owner inside the card service: which story notes it
 * lists, the card kept in step with them, the lines each of its offers
 * drew, and the lines on the card when the captain first saw it. A note is
 * hidden from the stack only while the Landed card is up and lists it
 * (`reconcile`), so no note is ever out of sight without a card that shows it.
 */
export class LandedCard {
  /** The lines each offer of the card drew, for the offers the stack may still show. */
  private readonly drawn = new Map<string, string[]>();
  /** The lines the card held when the captain first saw this lifecycle of it, and that lifecycle. */
  private read: { lifecycleId: string; lines: Set<string> } | undefined;
  private last = new Set<string>();
  private reconciling = false;
  /** When the last batch id this run minted went up, so two batches in one millisecond still differ. */
  private minted = 0;

  constructor(private readonly host: LandedCardHost) {}

  /** The open Landed card that lists this note in its place, as the last reconcile left the stack. */
  showing(cardId: string): string | undefined {
    return this.last.has(cardId) ? this.open()?.id : undefined;
  }

  /** The open Landed card, under whichever batch's id it went up. */
  open(): Card | undefined {
    for (const card of this.host.cards()) if (isLandedCard(card.id)) return card;
    return undefined;
  }

  /** Every line, oldest landing first. */
  lines(): LandedLine[] {
    const lines: LandedLine[] = [];
    for (const open of this.host.cards()) {
      if (isLandedCard(open.id) || !open.taskId) continue;
      const card = this.host.shown(open.id);
      if (!card || !takesLine(card)) continue;
      const task = this.host.task(open.taskId);
      const at = task ? this.host.landedAt(card) : undefined;
      if (!task || at === undefined) continue;
      lines.push({ card, task, at });
    }
    return lines.sort((a, b) => a.at - b.at || a.card.id.localeCompare(b.card.id));
  }

  /**
   * The captain saw an offer of the Landed card: the first sighting of a
   * lifecycle fixes the lines Got it reads, those that offer drew. Later
   * sightings of the same lifecycle change nothing, so a line that lands
   * while the captain reads stays for next time.
   */
  seen(card: Card): void {
    if (!isLandedCard(card.id) || !card.lifecycleId || !card.offerId) return;
    if (this.read?.lifecycleId === card.lifecycleId) return;
    const drawn = this.drawn.get(card.offerId);
    if (!drawn) return;
    this.read = { lifecycleId: card.lifecycleId, lines: new Set(drawn) };
  }

  /**
   * Got it on the Landed card (docs/card-authoring.md, "The Landed card"):
   * each story note it read is read as its own Got it reads it, and the
   * card leaves as read. A line that landed after the captain first saw
   * the card stays, and goes up on a new Landed card at the next push.
   * `told` hears each note it read, whose author is owed the read.
   */
  press(card: Card, submission?: unknown, told?: (note: Card) => void): "got-it" {
    const offer = (submission as { offerId?: unknown } | undefined)?.offerId;
    const notes = this.clearing(card, typeof offer === "string" ? offer : undefined);
    for (const note of notes) if (this.host.get(note.id)) this.host.read(note, submission, true);
    this.host.read(card, submission, false);
    this.cleared();
    for (const note of notes) told?.(note);
    return "got-it";
  }

  /**
   * The notes one Got it on the card reads: the lines it held when the
   * captain first saw it, else those the offer they pressed on drew, else
   * every line, each only while it is still a line.
   */
  private clearing(card: Card, offerId: string | undefined): Card[] {
    const lines = this.lines();
    const read = this.readOf(card);
    const drawn = offerId ? this.drawn.get(offerId) : undefined;
    const chosen = read ?? (drawn ? new Set(drawn) : undefined);
    return lines.filter((line) => !chosen || chosen.has(line.card.id)).map((line) => line.card);
  }

  /** Got it read the card: the next card that goes up is a new reading. */
  private cleared(): void {
    this.read = undefined;
    this.drawn.clear();
  }

  /** The lines the captain first saw on this lifecycle of the card, when they have seen it. */
  private readOf(card: Pick<Card, "lifecycleId">): Set<string> | undefined {
    return card.lifecycleId && this.read?.lifecycleId === card.lifecycleId
      ? this.read.lines
      : undefined;
  }

  /**
   * Bring the card in step with its lines: raised with its first line,
   * revised in place as lines come and go, and taken down once none is
   * left. Answers the ids of the notes it lists, which the stack draws only
   * there.
   */
  reconcile(): Set<string> {
    // A put or take-down inside a reconcile asks the stack again; it reads
    // the notes the last reconcile published instead of starting another.
    if (this.reconciling) return this.last;
    this.reconciling = true;
    try {
      return this.bringInStep();
    } finally {
      this.reconciling = false;
    }
  }

  private bringInStep(): Set<string> {
    const lines = this.lines();
    let open = this.open();
    if (lines.length === 0) {
      if (open) this.host.takeDown(open.id, "no-lines-left");
      this.read = undefined;
      this.drawn.clear();
      this.last = new Set();
      return this.last;
    }
    if (open?.id === LANDED_CARD_PREFIX) {
      this.host.takeDown(open.id, "batch-id");
      open = undefined;
    }
    const read = open ? this.readOf(open) : undefined;
    const card = landedCard(open?.id ?? this.batchId(), lines, read, this.host.now());
    if (!same(open, card))
      this.host.put(open ? { ...card, createdAt: open.createdAt } : card, { revise: !!open });
    const now = this.host.get(card.id);
    if (now?.offerId) {
      this.drawn.set(
        now.offerId,
        lines.map((line) => line.card.id),
      );
      const live = new Set([now.offerId, this.host.shown(now.id)?.offerId]);
      for (const offer of [...this.drawn.keys()]) if (!live.has(offer)) this.drawn.delete(offer);
    }
    this.last = now ? new Set(lines.map((line) => line.card.id)) : new Set();
    return this.last;
  }

  /**
   * A new batch's id, from when it goes up: later than every batch this run
   * raised, and after a restart later than the batches before it, while the
   * clock does not go back.
   */
  private batchId(): string {
    this.minted = Math.max(this.host.now(), this.minted + 1);
    return `${LANDED_CARD_PREFIX}-${this.minted.toString(36)}`;
  }
}

function same(open: Card | undefined, card: Card): boolean {
  return (
    !!open &&
    open.title === card.title &&
    open.body === card.body &&
    open.priority === card.priority
  );
}

/** When a line landed: its time today, else its day and time. */
function whenWords(at: number, now: number): string {
  const day = (time: number) => new Date(time).toDateString();
  return day(at) === day(now)
    ? formatTime(at, { hour: "numeric", minute: "2-digit" })
    : formatDateTime(at, { weekday: "short", hour: "numeric", minute: "2-digit" });
}

/** How a line keeps its note's fact strip: the strip's look, under a mark the stage does not lift into the Landed card's own foot. */
export const LANDED_FACTS_OPEN = '<div class="inf-facts" data-landed-facts>';

/**
 * A story note's own words inside its line: its body, with the host's fact
 * strip moved to the line's end and marked as the line's, since only the
 * Landed card's own strip may stand in its foot (`splitSettleFacts` takes
 * a body's last strip), and less any script or style, which would run or
 * restyle the whole Landed card.
 */
export function lineStory(body: string): string {
  const facts = splitSettleFacts(body);
  const story = facts
    ? `${facts.body}${LANDED_FACTS_OPEN}${facts.facts.slice(facts.facts.indexOf(">") + 1)}`
    : body;
  return story
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, "");
}

/**
 * A note's risk radar as its own card's chrome draws it (`RiskChart`), from
 * the same geometry, still: a body cannot hold the chrome's resting notes,
 * so each axis keeps its label in view and the drawing names every level
 * in words for a screen reader.
 */
export function landedRadar(risk: RiskAssessment): string {
  const { cx, cy, radius, axes, width, height } = riskRadarGeometry();
  const text = escapeCardText;
  const ring = (step: number) =>
    axes.map((axis) => radarPoint({ cx, cy }, (radius * step) / 3, axis.angle).join(",")).join(" ");
  const points = axes.map((axis) => {
    const level = risk.declared[axis.dimension].level;
    return {
      ...axis,
      level,
      at: radarPoint({ cx, cy }, (radius * riskStep(level)) / 3, axis.angle),
    };
  });
  const words = points
    .map(
      (point) =>
        `${RISK_LABELS[point.dimension].label}: ${RISK_LABELS[point.dimension].levels[point.level]}`,
    )
    .join("; ");
  return [
    `<svg class="inf-landed-radar" data-landed-radar viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${text(words)}">`,
    ...[1, 2, 3].map(
      (step) => `<polygon points="${ring(step)}" fill="none" style="stroke:var(--line-1)"/>`,
    ),
    ...axes.map((axis) => {
      const [x, y] = radarPoint({ cx, cy }, radius, axis.angle);
      return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" style="stroke:var(--line-1)"/>`;
    }),
    `<polygon points="${points.map((point) => point.at.join(",")).join(" ")}" stroke-width="1.25" stroke-linejoin="round" style="fill:var(--accent-dim);stroke:var(--accent)"/>`,
    ...axes.map(
      (axis) =>
        `<text x="${axis.label.x}" y="${axis.label.y}" text-anchor="${axis.label.anchor}" style="fill:var(--fg-3);font-family:var(--font-mono);font-size:11px">${text(RISK_LABELS[axis.dimension].label)}</text>`,
    ),
    ...points.map(
      (point) =>
        `<circle data-risk-dot="${point.dimension}" data-risk-level="${point.level}" cx="${point.at[0]}" cy="${point.at[1]}" r="4" stroke-width="1.5" style="fill:var(--${riskTone(point.level)});stroke:var(--bg-2)"/>`,
    ),
    "</svg>",
  ].join("");
}

/** The card's own look, in the design system's tokens. */
const LANDED_STYLE = [
  "<style>",
  ".inf-landed-head{font-family:var(--font-mono);font-size:11px;color:var(--fg-3);margin:12px 0 4px}",
  ".inf-landed-lines{list-style:none;margin:0;padding:0}",
  ".inf-landed-lines>li{margin:2px 0}",
  "details.inf-landed-line>summary,div.inf-landed-line{display:flex;gap:10px;align-items:baseline}",
  "details.inf-landed-line>summary{cursor:pointer}",
  ".inf-landed-title{flex:1;min-width:0}",
  ".inf-landed-key,.inf-landed-at{font-family:var(--font-mono);font-size:11px}",
  ".inf-landed-key{color:var(--fg-2)}",
  ".inf-landed-at{color:var(--fg-3)}",
  ".inf-landed-story{margin:6px 0 10px;padding:8px 12px;border-inline-start:2px solid var(--line-1)}",
  ".inf-landed-radar{display:block;margin:0 0 8px;max-width:100%;height:auto}",
  ".inf-landed-story>.inf-facts{margin-top:10px}",
  ".inf-landed-while{font-family:var(--font-mono);font-size:11px;color:var(--accent);margin:14px 0 4px;padding-top:6px;border-top:1px dashed var(--accent)}",
  "</style>",
].join("");

function lineMarkup(line: LandedLine, now: number, story: boolean): string {
  const text = escapeCardText;
  const key = line.task.key || line.task.id;
  return [
    `<li data-landed-line="${text(line.card.id)}">`,
    story ? '<details class="inf-landed-line"><summary>' : '<div class="inf-landed-line">',
    `<span class="inf-landed-key">${text(key)}</span>`,
    `<span class="inf-landed-title">${text(line.card.title)}</span>`,
    `<span class="inf-landed-at">${text(whenWords(line.at, now))}</span>`,
    story
      ? `</summary><div class="inf-landed-story">${line.card.risk ? landedRadar(line.card.risk) : ""}${lineStory(line.card.body)}</div></details>`
      : "</div>",
    "</li>",
  ].join("");
}

/**
 * The Landed card for these lines (oldest first): its title counts the
 * lines Got it reads and names the earliest landing; work the captain asked
 * for comes first, then the crew's own upkeep, every line of each in the
 * open; lines that landed after the captain first
 * saw this card sit under the accent line. Each line opens its story. When
 * the stories would pass what the window's card frame opens, the newest
 * lines go without them first; their keys still open their tasks.
 */
export function landedCard(
  id: string,
  lines: readonly LandedLine[],
  read: ReadonlySet<string> | undefined,
  now: number,
): Card {
  if (lines.length === 0) throw new Error("The Landed card lists at least one line.");
  let above = read ? lines.filter((line) => read.has(line.card.id)) : [...lines];
  let below = read ? lines.filter((line) => !read.has(line.card.id)) : [];
  // Every line it was opened with went elsewhere: what is left is a new reading.
  if (above.length === 0) {
    above = below;
    below = [];
  }
  for (let stories = lines.length; ; stories = Math.floor(stories / 2)) {
    const card = composed(
      id,
      above,
      below,
      now,
      new Set(lines.slice(0, stories).map((l) => l.card.id)),
    );
    if (stories === 0 || cardWindowLength(card.body) <= FRAME_TEMPLATE_MAX_BYTES) return card;
  }
}

function composed(
  id: string,
  above: readonly LandedLine[],
  below: readonly LandedLine[],
  now: number,
  stories: ReadonlySet<string>,
): Card {
  const text = escapeCardText;
  const line = (each: LandedLine) => lineMarkup(each, now, stories.has(each.card.id));
  const list = (each: readonly LandedLine[]) =>
    `<ul class="inf-landed-lines">${each.map(line).join("")}</ul>`;
  const asked = above.filter((each) => !upkeep(each));
  const crew = above.filter(upkeep);
  const parts: string[] = [LANDED_STYLE, `<p class="inf-muted">${text(m.cardLandedHow())}</p>`];
  if (asked.length > 0)
    parts.push(
      `<p class="inf-landed-head" data-landed-asked>${text(m.cardLandedAsked({ count: formatNumber(asked.length) }))}</p>`,
      list(asked),
    );
  if (crew.length > 0)
    parts.push(
      `<p class="inf-landed-head" data-landed-upkeep>${text(m.cardLandedUpkeep({ count: formatNumber(crew.length) }))}</p>`,
      list(crew),
    );
  if (below.length > 0)
    parts.push(
      // The label heads the list itself, so its dashed line spans the lines' own width.
      list(below).replace(
        '<ul class="inf-landed-lines">',
        `<ul class="inf-landed-lines"><li class="inf-landed-while" data-landed-while>${text(m.cardLandedWhileYouRead())}</li>`,
      ),
      `<p class="inf-muted" data-landed-clears>${text(m.cardLandedClears({ count: above.length }))}</p>`,
    );
  const earliest = Math.min(...above.map((each) => each.at));
  return {
    id,
    author: "host",
    priority: LANDED_CARD_PRIORITY,
    title: m.cardLandedTitle({ count: above.length, time: whenWords(earliest, now) }),
    meta: m.cardLandedMeta(),
    answeredBy: "firstmate",
    body: parts.join(""),
    actions: [],
    status: "ready",
    createdAt: earliest,
  } satisfies Card;
}
