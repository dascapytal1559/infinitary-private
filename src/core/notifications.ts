import { mergeEffectOf } from "@shared/cardActionEffects";
import {
  COMPLETION_CARD_HEADINGS,
  type DomNode,
  ELEMENT_TYPES,
  HEADING_TAGS,
  NON_COPY,
  textOf,
} from "@shared/cardHeadings";
import { CARD_LEVELS, type CardLevel, cardLevel } from "@shared/cardLevel";
import { type Card, type CardMessage, cardLabel, isStoryNote, onStage } from "@shared/cards";
import { endedLineWords } from "@shared/endedCard";
import * as m from "@shared/i18n/messages.generated";
import { SECRET_USE_CARD } from "@shared/secrets";
import { cutText } from "@shared/textCut";
import { DomUtils, ElementType, parseDocument } from "htmlparser2";

/**
 * Native notifications (capability-gap P2): exactly the events that already
 * raise cards reach Notification Center, and only while the window is not
 * focused. The card/feed split is the noise filter - feed lines never
 * notify - and a note Infinitary wrote from its own copy (`Card.appNote`)
 * makes none when it arrives, only for an answer to a reply under it. The notifier diffs card snapshots at the broadcast seam, so the
 * supervisor stays notification-free and every card producer is covered by
 * one observer.
 */

export type CardNotifierOptions = {
  /** False where nothing can be shown at all: no notice is made. */
  enabled: () => boolean;
  /** True while any app window is focused; focused means no notification. */
  focused: () => boolean;
  /**
   * Shows one notification (Electron Notification behind this, or a phone's
   * push, `./phonePush.ts`); its click opens `cardId`. `kind` says whether
   * the card is new (or newly raised) or its author answered the
   * captain's reply.
   */
  show: (notification: CardNotice) => void;
  /**
   * The level a card already shown alerts again at when it rises to it: its
   * own (`cardLevel`) on a computer, whose first notice of a Normal card may
   * have been left out by its setting. A phone that picked every card passes
   * Urgent alone, since it heard the card when it arrived.
   */
  raises?: (card: Card) => CardLevel;
  /**
   * What the record knows about a card that the card itself does not carry
   * (`NoticeFacts`); absent where nothing is known, as in a view of another
   * Mac, which then shows the card's own title and no project.
   */
  facts?: (card: Card, kind: CardNotice["kind"]) => NoticeFacts;
};

/**
 * Typed facts a notification's words need from the record, never from the
 * card's words: the project of the card's task, the task's title when the
 * card was drawn from its saved change story, and on a reply the author's
 * newest thread message since the captain's reply (`authorAnswer`).
 */
export type NoticeFacts = {
  project?: string | undefined;
  storyName?: string | undefined;
  answer?: string | undefined;
};

/**
 * One card-worthy moment, as every notifier shows it (INF-5030's plan,
 * arrangement A): the title is the ask line, what the card asks and its
 * project; the body is the work's name, a line break, then what it does.
 */
export type CardNotice = {
  kind: "card" | "reply";
  title: string;
  body: string;
  cardId: string;
  /**
   * A new or newly marked priority card: it plays the system sound on a Mac and
   * goes to the phone at once, not held while someone is at a computer.
   */
  priority?: true;
  /**
   * A new or newly High card: a computer that shows only Urgent and High cards posts it, with no sound, and an
   * iPhone on that choice is pushed it once nobody is at a computer, as an ordinary notification.
   */
  high?: true;
  /**
   * A new card asking to approve a use of a secret: like a priority card it
   * goes at once to a phone that picked every card, but it is no priority card, so it is worded,
   * sorted and sounded as any other (docs/phone-push.md, "Direct pushes").
   */
  approval?: true;
};

/**
 * The longest body, in UTF-16 code units, cut at a whole word. It rests on
 * what one push carries: the relay sends Apple the sealed card inside a
 * payload of at most 4,096 bytes (its `APPLE_PAYLOAD_LIMIT`), and this body,
 * with the 200-unit title and a card id, still fits after sealing and
 * base64url at three bytes a unit (`src/core/phonePush.test.ts`). The phone
 * and the Mac shorten what they draw themselves.
 */
export const NOTICE_BODY_LIMIT = 600;

export class CardNotifier {
  /**
   * Whether each last-seen card was waiting on its author
   * (the captain replied under it); also the "already notified" record.
   */
  private readonly seen = new Map<string, { waiting: boolean }>();
  /**
   * Cards that were on the stage and left it to await their author's answer
   * to the captain's reply: their return is a reply, not a new card.
   */
  private away = new Set<string>();
  /**
   * The highest level each card was met at, so a level alerts once a card: a
   * revision or its task's rank may lower it, and a later one raise it again.
   */
  private readonly met = new Map<string, CardLevel>();
  /** Ended cards standing in for a closing note, each already offered as one. */
  private notes = new Set<string>();
  private primed = false;

  constructor(private readonly options: CardNotifierOptions) {}

  /**
   * Observe one cards broadcast. The first snapshot only seeds the map:
   * cards restored from a previous run are old news, not notifications.
   * A card off the stage, awaiting its author, is not there yet: it
   * notifies when it reaches the stage, the moment the window shows it. A
   * kept card the captain replied under stays on the stage: its
   * author's answer notifies when the wait ends. An ended card is not news,
   * but one standing in for its task's closing note (`CardEnded.note`)
   * notifies once, as that note would.
   */
  observe(cards: Card[]): void {
    const live = new Set<string>();
    const away = new Set(
      cards
        .filter((entry) => !onStage(entry) && !entry.ended)
        .map((entry) => entry.id)
        .filter((id) => this.seen.has(id) || this.away.has(id)),
    );
    for (const card of cards.filter((entry) => onStage(entry) && !entry.ended)) {
      live.add(card.id);
      const before = this.seen.get(card.id);
      this.seen.set(card.id, { waiting: card.awaiting !== undefined });
      const shown = before !== undefined || this.away.has(card.id);
      const level = (this.options.raises ?? cardLevel)(card);
      const rises =
        CARD_LEVELS.indexOf(level) < CARD_LEVELS.indexOf(this.met.get(card.id) ?? "normal");
      const raised = shown && rises;
      if (rises) this.met.set(card.id, level);
      if (!this.primed) continue;
      // A new card, an answered reply or a shown card at a higher level is
      // news; a body update alone is not.
      const answered = before?.waiting === true && card.awaiting === undefined;
      if (before !== undefined && !answered && !raised) continue;
      // Only a new card carries its level's alert (`noticeFor`), so a raise is one.
      const kind = raised || !shown ? "card" : "reply";
      // Infinitary's own note asks nothing of the person when it arrives
      // (#656), though the first mate's answer to a reply under it does:
      // every surface reads these moments, so skipping it here quiets them all.
      if (card.appNote && kind === "card") continue;
      this.offer(card, kind);
    }
    const notes = cards.filter((entry) => entry.ended?.note);
    for (const card of notes) if (this.primed && !this.notes.has(card.id)) this.offer(card, "card");
    this.notes = new Set(notes.map((card) => card.id));
    for (const id of this.seen.keys()) {
      if (!live.has(id)) this.seen.delete(id);
    }
    // Kept while a card is off the stage; a closed card's id starts over.
    const open = new Set(cards.filter((entry) => !entry.ended).map((entry) => entry.id));
    for (const id of this.met.keys()) {
      if (!open.has(id)) this.met.delete(id);
    }
    this.away = away;
    this.primed = true;
  }

  private offer(card: Card, kind: CardNotice["kind"]): void {
    if (!this.options.enabled() || this.options.focused()) return;
    this.options.show(noticeFor(card, kind, this.options.facts));
  }

  /**
   * Starts over as at boot: the next snapshot only seeds. A view of another
   * Mac (docs/view.md) does this when it reads everything again, so what
   * that read finds is old news, as restored cards are.
   */
  forget(): void {
    this.seen.clear();
    this.away.clear();
    this.met.clear();
    this.notes.clear();
    this.primed = false;
  }

  /**
   * Seeds from a snapshot that was read rather than pushed, unless a push
   * has seeded since the last start: a push is never older than the read.
   */
  seed(cards: Card[]): void {
    if (!this.primed) this.observe(cards);
  }
}

/**
 * The level a moment alerts at. A reply carries none, and a card that ended
 * keeps its urgent mark for its place in the stack alone (`cardLevel`).
 */
function alertLevel(card: Card, kind: CardNotice["kind"]): CardLevel {
  return kind === "card" ? cardLevel(card) : "normal";
}

/** One card-worthy moment of `card` in its words now. */
export function noticeFor(
  card: Card,
  kind: CardNotice["kind"],
  facts: CardNotifierOptions["facts"],
): CardNotice {
  const level = alertLevel(card, kind);
  return {
    kind,
    cardId: card.id,
    ...noticeWords(card, kind, facts),
    ...(level === "urgent" ? { priority: true as const } : {}),
    ...(level === "high" ? { high: true as const } : {}),
    ...(kind === "card" && asksForSecretUse(card) ? { approval: true as const } : {}),
  };
}

/** Only the app raises a use card, so an agent's card under the same id never counts. */
function asksForSecretUse(card: Card): boolean {
  return card.author === "host" && card.id.startsWith(SECRET_USE_CARD);
}

/** The ask line, the name and the gist, in arrangement A. */
function noticeWords(
  card: Card,
  kind: CardNotice["kind"],
  factsOf: CardNotifierOptions["facts"],
): Pick<CardNotice, "title" | "body"> {
  const facts = factsOf?.(card, kind) ?? {};
  const ask = askWord(card, kind);
  const title = facts.project ? m.noticeAskInProject({ ask, project: facts.project }) : ask;
  const name = oneLine(facts.storyName || card.title);
  const gist = oneLine(
    card.ended
      ? endedLineWords(card.ended)
      : (kind === "reply" && facts.answer) || bodyGist(card.body),
  );
  return { title, body: cutAtWord(gist ? `${name}\n${gist}` : name, NOTICE_BODY_LIMIT) };
}

/**
 * What the card asks, from typed facts alone: that it ended, a merge button, the story
 * note of a task that merges on its own, an author's answer, or else the
 * card's kind chip.
 */
function askWord(card: Card, kind: CardNotice["kind"]): string {
  if (alertLevel(card, kind) === "urgent") return m.noticePriority();
  if (card.ended) return m.uiCardKindEnded();
  if (card.actions.some((action) => mergeEffectOf(action))) return m.noticeReadyToMerge();
  if (isStoryNote(card)) return m.mergesOnItsOwn();
  if (kind === "reply") return m.noticeReply();
  return cardLabel(card) === "decision" ? m.uiCardKindDecision() : m.uiCardKindNote();
}

/**
 * The author's newest thread message since the captain's newest reply,
 * undefined when the author answered only by revising the card. Host lines
 * and revision lines are not an answer.
 */
export function authorAnswer(messages: readonly CardMessage[]): string | undefined {
  const lastCaptain = messages.findLastIndex((message) => message.who === "captain");
  if (lastCaptain < 0) return undefined;
  return messages
    .slice(lastCaptain + 1)
    .findLast((message) => message.who !== "host" && !message.revision && message.text.trim())
    ?.text;
}

const NOT_GIST = new Set([
  ...NON_COPY,
  "figure",
  "svg",
  "table",
  "details",
  "form",
  "fieldset",
  "input",
  "select",
  "textarea",
  "button",
  "label",
  "img",
  "video",
  "audio",
  "canvas",
]);
/**
 * The app's own lines on a card: its facts strip, its follow-ups, its merge
 * line, and a plan card's "When each part and step starts" and its steps
 * only the captain can do, which sit among the author's words, a finding card's
 * Advice block and a plan card's Critique block, which open them.
 */
const HOST_MARKS = [
  "data-facts",
  "data-followups",
  "data-merge-line",
  "data-inf-plan-parts",
  "data-inf-plan-steps",
  "data-inf-review-advice-block",
  "data-inf-plan-critique-block",
];
/** Elements whose text is one prose block. */
const BLOCKS = new Set(["p", "li", "blockquote", "dd", "dt", "pre", "figcaption"]);
const INLINE = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "br",
  "cite",
  "code",
  "em",
  "i",
  "kbd",
  "mark",
  "q",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
  "u",
]);

type Element = DomNode & { attribs?: Record<string, string> };

/**
 * The mark a card puts on the words its notification ends with, where its
 * body opens with a label instead of a sentence, as the app's cards of
 * labelled rows do: a secret approval, a bring and an ask-ahead card mark
 * their requester's reason. The notifier reads the mark on any card, so it
 * never learns which card set it.
 */
const GIST_MARK = "data-inf-gist";

/**
 * The body's gist, found by its structure, never its words: the first
 * element marked `GIST_MARK`; else, on a body with the completion headings,
 * the first prose block under What changed; otherwise the first prose
 * block. Empty when the body has none.
 */
export function bodyGist(body: string): string {
  const document = parseDocument(body, { decodeEntities: true });
  const marked = DomUtils.findOne((node) => GIST_MARK in node.attribs, document.children);
  const markedText = marked ? oneLine(proseOf(marked as Element)) : "";
  if (markedText) return markedText;
  const blocks = proseBlocks(document.children as unknown as Element[]);
  const underWhatChanged = blocks.find((block) => block.heading === COMPLETION_CARD_HEADINGS[1]);
  return (underWhatChanged ?? blocks[0])?.text ?? "";
}

function proseBlocks(nodes: Element[]): { heading: string | undefined; text: string }[] {
  const blocks: { heading: string | undefined; text: string }[] = [];
  let heading: string | undefined;
  const add = (text: string) => {
    const line = oneLine(text);
    if (line) blocks.push({ heading, text: line });
  };
  const skipped = (node: Element) =>
    NOT_GIST.has(node.name?.toLowerCase() ?? "") ||
    HOST_MARKS.some((mark) => node.attribs?.[mark] !== undefined);
  const walk = (nodes: Element[]) => {
    let run = "";
    for (const node of nodes) {
      const name = node.name?.toLowerCase() ?? "";
      const inline =
        node.type === ElementType.Text || (ELEMENT_TYPES.has(node.type) && INLINE.has(name));
      if (inline) {
        if (!ELEMENT_TYPES.has(node.type) || !skipped(node)) run += ` ${proseOf(node)}`;
        continue;
      }
      add(run);
      run = "";
      if (!ELEMENT_TYPES.has(node.type) || skipped(node)) continue;
      if (HEADING_TAGS.has(name)) heading = oneLine(textOf(node));
      else if (BLOCKS.has(name)) add(proseOf(node));
      else walk((node.children ?? []) as Element[]);
    }
    add(run);
  };
  walk(nodes);
  return blocks;
}

function proseOf(node: Element): string {
  if (node.type === ElementType.Text) return node.data ?? "";
  if (!ELEMENT_TYPES.has(node.type)) return "";
  const name = node.name?.toLowerCase() ?? "";
  if (NOT_GIST.has(name) || HOST_MARKS.some((mark) => node.attribs?.[mark] !== undefined))
    return "";
  if (name === "br") return " ";
  return ((node.children ?? []) as Element[]).map(proseOf).join("");
}

/**
 * One line of plain words: control characters, which a push would carry as
 * six-byte escapes, go with the line breaks.
 */
function oneLine(text: string): string {
  return (
    text
      // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point.
      .replace(/[\s\u0000-\u001f\u007f]+/g, " ")
      .replace(/ ([.,;:!?])/g, "$1")
      .trim()
  );
}

function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = cutText(text, max - 1);
  const space = room.search(/\s\S*$/);
  return `${(space > 0 ? room.slice(0, space) : room).trimEnd()}…`;
}
