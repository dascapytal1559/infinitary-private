import { type SentFile, sentFilesOf, sentPicturesOf, shownLineText } from "@shared/attachments";
import { NOTE_DONE_ACTION_ID } from "@shared/cardLeave";
import { cardActionSchema, cardLabel } from "@shared/cards";
import {
  CONVERSATION_PAGE_DEFAULT,
  type ConversationAnswer,
  type ConversationCard,
  type ConversationCursor,
  type ConversationPage,
  type ConversationPageRequest,
  type ConversationRound,
  newerRound,
} from "@shared/conversation";
import { INTERRUPT_FIRSTMATE_OP } from "@shared/hostOps";
import { saidLine } from "@shared/i18n/said";
import { CREWMATE_TAB_VIA } from "@shared/provenance";
import type { TaskThreadLine, TaskThreadPage, TaskThreadRequest } from "@shared/taskThread";
import { passedOnSaid } from "@shared/threadLines";
import { THROUGH_THE_COMMAND, THROUGH_THE_VOICE } from "@shared/through";
import { z } from "zod";
import { redactObserveText } from "../observe/redact";
import { parseDeliveryFacts } from "../orchestrator/answerDelivery";
import { ASK_STEERED_VIA, askReceipt, replyOf, shownAsk } from "./askStore";
import { attachmentsOf, MESSAGE_COLUMNS, type MessageRow, messageOf } from "./cardThreadRows";
import type { AppDatabase } from "./db";
import { closingGotIt, gotItReversed } from "./noteReturnRead";
import { askFiles, choiceFiles, lineFiles, spanWords, steerFiles, steerTyped } from "./sentFiles";
import { askPictures, choicePictures, steerPictures } from "./sentPictureRead";
import { prepared } from "./statements";

/**
 * The conversation's paged read (docs/composer.md "The conversation"): the
 * captain's messages (`captain_asks`), their own presses of a card's buttons
 * (`card_observations` rows of kind `action` whose actor is the captain; a
 * body script's choice is the `frame` actor and never counts) and the lines
 * they typed under cards (`card_messages`), merged newest first.
 *
 * A line typed under the first mate's own card is saved twice, as a card
 * line and as a message that names that line (`typed_card_id`,
 * `typed_line`, INF-6115 piece 3): the message draws the round and the
 * line it names is left out. A message saved before that link existed has
 * none, so it and its line both draw.
 *
 * Each record is read by its own time index up to one page past the cursor,
 * and the three are merged here. A round's id is its record's letter and
 * row number, the number padded to a fixed width, so rounds of the same
 * millisecond order the same way by id here, in SQL, and by row number in
 * each time index, which ends in the row.
 *
 * A page asked for one project (`projectId`, the window's project focus,
 * docs/project-focus.md) holds only the rounds about that project and those
 * about no project, as a card about no task stays on the stack, so it stays
 * full. A press or a line takes its card's project, the project of the
 * card's task. A message takes the card it was typed under, else the work
 * task it was tied to; a question filed in Scratch is about no project.
 * Each read tests its records' project itself, so it walks its time index
 * past the records about other projects without building their rounds; a
 * read for every project walks no further than the page. Each task's
 * project is read here, so a card about a closed task the board no longer
 * lists is placed too.
 */

/**
 * Before the cursor: `at` earlier, or the same `at` and a smaller id. The
 * bound on `at` alone comes first, so each read seeks its time index.
 */
// i18n-exempt: SQL, never shown to a person
const BEFORE = "at <= ? AND (at < ? OR key < ?)";

/** About the project asked for, or about no project; a bound null asks for every project. */
// i18n-exempt: SQL, never shown to a person
const IN_FOCUS = "(? IS NULL OR project_id IS NULL OR project_id = ?)";

/** The project of the card `id` names, its task's; null for a card about no task. */
// i18n-exempt: SQL, never shown to a person
const cardProject = (id: string) =>
  `(SELECT t.project_id FROM cards AS c JOIN tasks AS t ON t.id = c.task_id WHERE c.id = ${id})`;

// i18n-exempt: SQL, never shown to a person
const ASKS = `SELECT * FROM (
  SELECT 'a:' || printf('%019d', rowid) AS key, rowid AS seq, id AS ask_id, at, text, images_json, reply, delivery_facts, through, spoken, call_turn, typed_card_id, typed_line, captain_text,
    taken_back_at, (SELECT o.text FROM captain_asks AS o WHERE o.id = q.correction_of) AS replaced,
    (SELECT o.delivery_facts FROM captain_asks AS o WHERE o.id = q.correction_of) AS replaced_facts,
    (SELECT o.images_json FROM captain_asks AS o WHERE o.id = q.correction_of) AS replaced_files,
    CASE WHEN EXISTS (SELECT 1 FROM cards AS c WHERE c.id = q.typed_card_id) THEN ${cardProject("q.typed_card_id")}
      ELSE (SELECT t.project_id FROM tasks AS t WHERE t.id = q.task_id AND t.kind = 'work') END AS project_id
  FROM captain_asks AS q WHERE ${shownAsk("q")}) WHERE ${BEFORE} AND ${IN_FOCUS} ORDER BY at DESC, seq DESC LIMIT ?`;

// i18n-exempt: SQL, never shown to a person
const ACTIONS = `SELECT * FROM (
  SELECT 'o:' || printf('%019d', o.seq) AS key, o.seq, o.id AS press, o.recorded_at AS at, o.card_id, o.payload_json,
    ${cardProject("o.card_id")} AS project_id FROM card_observations AS o
  WHERE o.kind = 'action' AND o.actor = 'captain') WHERE ${BEFORE} AND ${IN_FOCUS}
  ORDER BY at DESC, seq DESC LIMIT ?`;

// i18n-exempt: SQL, never shown to a person
const LINES = `SELECT * FROM (
  SELECT 'm:' || printf('%019d', m.id) AS key, m.id AS line, m.at AS at, m.card_id, m.text, m.attachments_json,
    m.captain_text, m.files_json, m.through, ${cardProject("m.card_id")} AS project_id FROM card_messages AS m
  WHERE m.who = 'captain' AND NOT EXISTS (
    SELECT 1 FROM captain_asks AS a WHERE a.typed_card_id = m.card_id AND a.typed_line = m.id))
  WHERE ${BEFORE} AND ${IN_FOCUS} ORDER BY at DESC, line DESC LIMIT ?`;

// i18n-exempt: SQL, never shown to a person
const TYPED =
  "SELECT captain_text FROM card_messages WHERE id = ? AND card_id = ? AND who = 'captain'";

// i18n-exempt: SQL, never shown to a person
const CARD = `SELECT c.id, c.title, c.actions_json, c.task_id, t.key AS task_key
  FROM cards AS c LEFT JOIN tasks AS t ON t.id = c.task_id WHERE c.id = ?`;

/**
 * The author's first line after the captain's and before the captain's next
 * one, which has its own answer; the host's own lines are not an answer.
 */
// i18n-exempt: SQL, never shown to a person
const ANSWER = `SELECT who, text, at FROM card_messages AS a
  WHERE a.card_id = ? AND a.id > ? AND a.who IN ('firstmate', 'crewmate')
  AND NOT EXISTS (SELECT 1 FROM card_messages AS c
    WHERE c.card_id = a.card_id AND c.who = 'captain' AND c.id > ? AND c.id < a.id)
  ORDER BY a.id LIMIT 1`;

const ACTIONS_JSON = z.array(cardActionSchema);

type Keyed = { key: string; at: number };
type AskRow = Keyed & {
  ask_id: string;
  text: string;
  images_json: string | null;
  reply: string | null;
  delivery_facts: string | null;
  through: string | null;
  spoken: number | null;
  call_turn: string | null;
  typed_card_id: string | null;
  typed_line: number | null;
  captain_text: string | null;
  taken_back_at: number | null;
  /** The words of the message this one replaced, when it did. */
  replaced: string | null;
  replaced_facts: string | null;
  replaced_files: string | null;
};
type ActionRow = Keyed & { seq: number; press: string; card_id: string; payload_json: string };
type LineRow = Keyed & {
  line: number;
  card_id: string;
  text: string;
  attachments_json: string | null;
  captain_text: string | null;
  files_json: string | null;
  through: string | null;
};
type CardRow = {
  id: string;
  title: string;
  actions_json: string;
  task_id: string | null;
  task_key: string | null;
};

type Pending =
  | { source: "ask"; row: AskRow }
  | { source: "action"; row: ActionRow }
  | { source: "line"; row: LineRow };

export function readConversation(
  db: AppDatabase,
  request: ConversationPageRequest = {},
): ConversationPage {
  const limit = request.limit ?? CONVERSATION_PAGE_DEFAULT;
  const cards = new Map<string, ConversationCard | null>();
  const cardOf = (id: string): ConversationCard | null => {
    if (!cards.has(id)) cards.set(id, cardRef(db, id));
    return cards.get(id) ?? null;
  };
  const rounds: ConversationRound[] = [];
  let before: ConversationCursor | undefined = request.before;
  // A round whose card is gone, a press of a button the card never declared or
  // one that only interrupts draws nothing: read on until the page is full or
  // nothing is left.
  for (;;) {
    const { pending, more } = nextPage(db, before, request.projectId, limit - rounds.length);
    for (const item of pending) {
      const round = roundOf(db, item, cardOf);
      if (round) rounds.push(round);
    }
    const last = pending.at(-1);
    if (!more) return { rounds, more: false };
    if (rounds.length >= limit) return { rounds, more: true };
    if (!last) return { rounds, more: false };
    before = { at: last.row.at, id: last.row.key };
  }
}

/** The next `limit` records past `before` in `projectId`, merged newest first, and whether any remain. */
function nextPage(
  db: AppDatabase,
  before: ConversationCursor | undefined,
  projectId: string | undefined,
  limit: number,
): { pending: Pending[]; more: boolean } {
  const at = before?.at ?? Number.MAX_SAFE_INTEGER;
  const key = before?.id ?? "";
  const focus = projectId ?? null;
  const args = [at, at, key, focus, focus, limit + 1];
  const all: Pending[] = [
    ...(prepared(db, ASKS).all(...args) as AskRow[]).map((row) => ({
      source: "ask" as const,
      row,
    })),
    ...(prepared(db, ACTIONS).all(...args) as ActionRow[]).map((row) => ({
      source: "action" as const,
      row,
    })),
    ...(prepared(db, LINES).all(...args) as LineRow[]).map((row) => ({
      source: "line" as const,
      row,
    })),
  ];
  all.sort((a, b) => newerRound({ at: a.row.at, id: a.row.key }, { at: b.row.at, id: b.row.key }));
  return { pending: all.slice(0, limit), more: all.length > limit };
}

function roundOf(
  db: AppDatabase,
  item: Pending,
  cardOf: (id: string) => ConversationCard | null,
): ConversationRound | undefined {
  const { key: id, at } = item.row;
  if (item.source === "ask") {
    const row = item.row;
    const you = askReceipt({
      text: row.text,
      deliveryFacts: parseDeliveryFacts(row.delivery_facts),
      messageFiles: askFiles(row.images_json),
    });
    const reply = replyOf(row.reply);
    const waits = reply?.interrupted ? { askId: row.ask_id } : {};
    const sent = sentPicturesOf({ kind: "ask", id: row.ask_id }, askPictures(row.images_json));
    const files = askFiles(row.images_json).length
      ? withFiles(
          askReceiptWords(row) ?? typedUnder(db, row.typed_card_id, row.typed_line),
          askFiles(row.images_json),
        )
      : {};
    const card = row.typed_card_id ? cardOf(row.typed_card_id) : null;
    if (card && row.typed_card_id && row.typed_line !== null) {
      return {
        id,
        at,
        kind: "reply",
        card,
        you,
        answer: answerOf(db, row.typed_card_id, row.typed_line),
        reply,
        ...waits,
        ...(sent ? { sent } : {}),
        ...files,
      };
    }
    return {
      id,
      at,
      kind: "message",
      you,
      reply,
      ...waits,
      ...(row.through === THROUGH_THE_COMMAND ? { through: THROUGH_THE_COMMAND } : {}),
      ...(row.spoken === 1 ? { spoken: true as const } : {}),
      ...(row.call_turn ? { callTurn: row.call_turn } : {}),
      ...(row.taken_back_at !== null ? { takenBack: true as const } : {}),
      // A spoken request that finished the one it replaced is no edit: it shows alone.
      ...(row.replaced !== null && row.spoken !== 1
        ? {
            replaces: askReceipt({
              text: row.replaced,
              deliveryFacts: parseDeliveryFacts(row.replaced_facts),
              messageFiles: askFiles(row.replaced_files),
            }),
          }
        : {}),
      ...(sent ? { sent } : {}),
      ...files,
    };
  }
  const card = cardOf(item.row.card_id);
  if (!card) return undefined;
  if (item.source === "line") {
    const row = item.row;
    const sent = sentPicturesOf({ kind: "card-message", id: row.line }, attachmentsOf(row));
    const files = withFiles(row.captain_text ?? undefined, lineFiles(row.files_json));
    return {
      id,
      at,
      kind: "reply",
      card,
      // A view without the file rows reads this; it never holds the preview.
      you: shownLineText({ text: row.text, ...files, sent }),
      answer: answerOf(db, row.card_id, row.line),
      ...(row.through === THROUGH_THE_VOICE ? { spoken: true as const } : {}),
      ...(sent ? { sent } : {}),
      // A line that sent pictures shows their words without the app's picture line.
      ...(sent && row.captain_text !== null && !files.words ? { words: row.captain_text } : {}),
      ...files,
    };
  }
  const label = labelOf(item.row.payload_json);
  if (label === undefined) return undefined;
  const sent = sentPicturesOf(
    { kind: "choice", id: item.row.seq },
    choicePictures(item.row.payload_json),
  );
  const files = choiceFiles(item.row.payload_json);
  // A round here would push the message that waits for Try again out of the
  // strip, which an interrupt from the message box leaves in place.
  if (onlyInterrupts(item.row.payload_json)) return undefined;
  return {
    id,
    at,
    kind: "choice",
    card,
    label,
    ...(pressedByVoice(item.row.payload_json) ? { spoken: true as const } : {}),
    ...(sent ? { sent } : {}),
    ...(files.length ? { files } : {}),
    ...gotItOf(db, item.row),
  };
}

/** What a Got it round says of its note: still closed by this press, or brought back since. */
function gotItOf(db: AppDatabase, row: ActionRow): { bringBack?: true; takenBack?: true } {
  if (!pressedNoteDone(row.payload_json)) return {};
  if (gotItReversed(db, row.card_id, row.press)) return { takenBack: true };
  return closingGotIt(db, row.card_id)?.press === row.press ? { bringBack: true } : {};
}

/** Whether the press was a note's own button, Got it or Done, which spares every other round the reads. */
function pressedNoteDone(payload: string): boolean {
  try {
    return (JSON.parse(payload) as { actionId?: unknown }).actionId === NOTE_DONE_ACTION_ID;
  } catch {
    return false;
  }
}

/**
 * A round's files beside the captain's own words, which a view shows in
 * their place; without their words the round keeps its text and draws no row.
 */
function withFiles(
  words: string | undefined,
  files: readonly SentFile[],
): { files?: SentFile[]; words?: string } {
  const shown = sentFilesOf(files);
  return words !== undefined && shown ? { files: shown, words } : {};
}

/** A message's own words: the receipt a card reply kept, or what they typed in the message box. */
function askReceiptWords(row: AskRow): string | undefined {
  return parseDeliveryFacts(row.delivery_facts).receipt ?? row.captain_text ?? undefined;
}

/** What the captain typed on the card line a message names. */
function typedUnder(
  db: AppDatabase,
  cardId: string | null,
  line: number | null,
): string | undefined {
  if (cardId === null || line === null) return undefined;
  const row = prepared(db, TYPED).get(line, cardId) as { captain_text: string | null } | undefined;
  return row?.captain_text ?? undefined;
}

/** Whether a call's voice pressed the button (`cardPressInputSchema`'s `voice`). */
function pressedByVoice(payload: string): boolean {
  try {
    const parsed = JSON.parse(payload) as { input?: { kind?: unknown } };
    return parsed.input?.kind === "voice";
  } catch {
    return false;
  }
}

/** Whether the press was the quiet card's Interrupt and sent nothing from the card's field. */
function onlyInterrupts(payload: string): boolean {
  try {
    const { effect, answers, carried } = JSON.parse(payload) as {
      effect?: { op?: unknown } | null;
      answers?: unknown;
      carried?: unknown;
    };
    return effect?.op === INTERRUPT_FIRSTMATE_OP && !answers && !carried;
  } catch {
    return false;
  }
}

/** The button's words, from an action the card declared. */
function labelOf(payload: string): string | undefined {
  try {
    const parsed = JSON.parse(payload) as { recognized?: unknown; label?: unknown };
    if (parsed.recognized !== true) return undefined;
    return typeof parsed.label === "string" ? parsed.label : undefined;
  } catch {
    return undefined;
  }
}

function answerOf(db: AppDatabase, cardId: string, line: number): ConversationAnswer | null {
  const row = prepared(db, ANSWER).get(cardId, line, line) as ConversationAnswer | undefined;
  return row ? { who: row.who, text: row.text, at: row.at } : null;
}

function cardRef(db: AppDatabase, id: string): ConversationCard | null {
  const row = prepared(db, CARD).get(id) as CardRow | undefined;
  if (!row) return null;
  let actions: z.infer<typeof ACTIONS_JSON> = [];
  try {
    actions = ACTIONS_JSON.parse(JSON.parse(row.actions_json));
  } catch {
    // An unreadable list reads as a card with no buttons: a note.
  }
  return {
    id: row.id,
    title: row.title,
    presentation: cardLabel({ actions }),
    ...(row.task_id ? { taskId: row.task_id } : {}),
    ...(row.task_key ? { taskKey: row.task_key } : {}),
  };
}

/**
 * One task's thread (`inf:tasks:thread`): the captain's lines and presses
 * under its cards, the answers to those lines, the lines they typed to its
 * crewmate outside a card, and the crewmate's answers to those. Lines to the
 * first mate (`captain_asks`) belong to the conversation, not here. A line
 * typed under a card is read here even when it is also a message to the first
 * mate, since this read has no message row to stand for it.
 *
 * A card line by the host, and an author's line no line of the captain's
 * came before on that card, are no part of what the two said to each other.
 * The app's own lines here are read from the task's record, since the card
 * lines saying the same are written once per open card: its change of model,
 * and each message to the first mate that was passed on to its crewmate.
 */
// i18n-exempt: SQL, never shown to a person
const THREAD_LINES_FROM = `FROM card_messages AS m JOIN cards AS c ON c.id = m.card_id
  WHERE c.task_id = ? AND (m.who = 'captain' OR (m.who IN ('crewmate', 'firstmate') AND EXISTS (
    SELECT 1 FROM card_messages AS q WHERE q.card_id = m.card_id AND q.who = 'captain' AND q.id < m.id)))`;

// i18n-exempt: SQL, never shown to a person
const THREAD_ACTIONS_FROM = `FROM card_observations AS o JOIN cards AS c ON c.id = o.card_id
  WHERE c.task_id = ? AND o.kind = 'action' AND o.actor = 'captain'
    AND CASE WHEN json_valid(o.payload_json) THEN json_type(o.payload_json, '$.recognized') = 'true'
      AND json_type(o.payload_json, '$.label') = 'text' ELSE 0 END`;

// i18n-exempt: SQL, never shown to a person
const THREAD_EVENTS_FROM = `FROM task_events WHERE task_id = ?
  AND ((kind = 'steered' AND actor = 'captain'
      AND CASE WHEN json_valid(data_json) THEN json_extract(data_json, '$.via') END = '${CREWMATE_TAB_VIA}')
    OR (kind IN ('replied', 'note')
      AND CASE WHEN json_valid(data_json) THEN json_extract(data_json, '$.thread') END = 1))`;

/**
 * The messages a recorded steer gave the task (`TaskCapture.askReached`), each
 * when it was passed on: one saved before the mark kept that time reads at its
 * attachment, which the same steer made.
 */
// i18n-exempt: SQL, never shown to a person
const THREAD_PASSED_FROM = `FROM task_events WHERE task_id = ? AND kind = 'ask'
  AND CASE WHEN json_valid(data_json) THEN json_type(data_json, '$.refused') IS NOT 'true'
    AND (json_type(data_json, '$.passed') = 'object'
      OR json_extract(data_json, '$.via') = '${ASK_STEERED_VIA}') END`;

// i18n-exempt: SQL, never shown to a person
const THREAD_LINES = `SELECT * FROM (SELECT 'm:' || printf('%019d', m.id) AS key, m.id AS seq, ${MESSAGE_COLUMNS}
  ${THREAD_LINES_FROM}) WHERE ${BEFORE} ORDER BY at DESC, seq DESC LIMIT ?`;

// i18n-exempt: SQL, never shown to a person
const THREAD_ACTIONS = `SELECT * FROM (SELECT 'o:' || printf('%019d', o.seq) AS key, o.seq, o.recorded_at AS at,
  o.card_id, o.payload_json ${THREAD_ACTIONS_FROM}) WHERE ${BEFORE} ORDER BY at DESC, seq DESC LIMIT ?`;

// i18n-exempt: SQL, never shown to a person
const THREAD_EVENTS = `SELECT * FROM (SELECT 'e:' || printf('%019d', id) AS key, id AS seq, at, actor, kind, text,
  data_json ${THREAD_EVENTS_FROM}) WHERE ${BEFORE} ORDER BY at DESC, seq DESC LIMIT ?`;

// i18n-exempt: SQL, never shown to a person
const THREAD_PASSED = `SELECT * FROM (SELECT 'p:' || printf('%019d', id) AS key, id AS seq,
  COALESCE(json_extract(data_json, '$.passed.at'), at) AS at, json_extract(data_json, '$.passed.gist') AS gist
  ${THREAD_PASSED_FROM}) WHERE ${BEFORE} ORDER BY at DESC, seq DESC LIMIT ?`;

// i18n-exempt: SQL, never shown to a person
const THREAD_TOTAL = `SELECT (SELECT COUNT(*) ${THREAD_LINES_FROM}) + (SELECT COUNT(*) ${THREAD_ACTIONS_FROM})
  + (SELECT COUNT(*) ${THREAD_EVENTS_FROM}) + (SELECT COUNT(*) ${THREAD_PASSED_FROM}) AS total`;

type ThreadEventRow = Keyed & {
  seq: number;
  actor: string;
  kind: string;
  text: string;
  data_json: string | null;
};

type PassedRow = Keyed & { seq: number; gist: string | null };

type ThreadPending =
  | { source: "line"; row: Keyed & MessageRow & { seq: number } }
  | { source: "action"; row: ActionRow }
  | { source: "event"; row: ThreadEventRow }
  | { source: "passed"; row: PassedRow };

export function readTaskThread(db: AppDatabase, request: TaskThreadRequest): TaskThreadPage {
  const limit = request.limit ?? CONVERSATION_PAGE_DEFAULT;
  const at = request.before?.at ?? Number.MAX_SAFE_INTEGER;
  const args = [request.taskId, at, at, request.before?.id ?? "", limit + 1];
  const all: ThreadPending[] = [
    ...(prepared(db, THREAD_LINES).all(...args) as (Keyed & MessageRow & { seq: number })[]).map(
      (row) => ({ source: "line" as const, row }),
    ),
    ...(prepared(db, THREAD_ACTIONS).all(...args) as ActionRow[]).map((row) => ({
      source: "action" as const,
      row,
    })),
    ...(prepared(db, THREAD_EVENTS).all(...args) as ThreadEventRow[]).map((row) => ({
      source: "event" as const,
      row,
    })),
    ...(prepared(db, THREAD_PASSED).all(...args) as PassedRow[]).map((row) => ({
      source: "passed" as const,
      row,
    })),
  ];
  all.sort((a, b) => newerRound({ at: a.row.at, id: a.row.key }, { at: b.row.at, id: b.row.key }));
  const cards = new Map<string, ConversationCard | null>();
  const cardOf = (id: string): ConversationCard | null => {
    if (!cards.has(id)) cards.set(id, cardRef(db, id));
    return cards.get(id) ?? null;
  };
  const { total } = prepared(db, THREAD_TOTAL).get(
    request.taskId,
    request.taskId,
    request.taskId,
    request.taskId,
  ) as { total: number };
  return {
    lines: all.slice(0, limit).map((item) => threadLineOf(request.taskId, item, cardOf)),
    more: all.length > limit,
    total,
  };
}

/**
 * A number for the renderer's keys, unique across the four records and
 * ascending with time; the records' own row numbers collide with each other.
 */
function threadLineId(at: number, seq: number, source: number): number {
  return at * 1000 + (seq % 100) * 10 + source;
}

function threadLineOf(
  taskId: string,
  item: ThreadPending,
  cardOf: (id: string) => ConversationCard | null,
): TaskThreadLine {
  const { key, at } = item.row;
  if (item.source === "line") {
    const { row } = item;
    const message = messageOf(row);
    const sent = sentPicturesOf({ kind: "card-message", id: row.id }, attachmentsOf(row));
    const card = cardOf(row.card_id);
    return {
      key,
      message: { ...message, id: threadLineId(at, row.seq, 0), ...(sent ? { sent } : {}) },
      ...(card ? { card } : {}),
    };
  }
  if (item.source === "action") {
    const { row } = item;
    const card = cardOf(row.card_id);
    const sent = sentPicturesOf({ kind: "choice", id: row.seq }, choicePictures(row.payload_json));
    const files = sentFilesOf(choiceFiles(row.payload_json));
    return {
      key,
      choice: true,
      message: {
        id: threadLineId(at, row.seq, 1),
        cardId: row.card_id,
        who: "captain",
        text: labelOf(row.payload_json) ?? "",
        at,
        ...(pressedByVoice(row.payload_json) ? { through: THROUGH_THE_VOICE } : {}),
        ...(sent ? { sent } : {}),
        ...(files ? { files } : {}),
      },
      ...(card ? { card } : {}),
    };
  }
  const base = {
    id: threadLineId(at, item.row.seq, item.source === "passed" ? 3 : 2),
    // No card: the id of the reply box these lines were typed in (`pageQueue`).
    cardId: `page:${taskId}`,
    at,
  };
  if (item.source === "passed") {
    const line = saidLine(passedOnSaid(1, item.row.gist ?? undefined));
    return { key, message: { ...base, who: "host", ...line } };
  }
  const { row } = item;
  if (row.kind === "replied") {
    return { key, message: { ...base, who: "crewmate", text: row.text } };
  }
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(row.data_json ?? "null") as Record<string, unknown> | null;
  } catch {
    // The query only returns rows whose data parses.
  }
  if (row.kind === "note") {
    // The only marked note is a change of model (`threadLineData`).
    const words = typeof data?.threadWords === "string" ? data.threadWords : row.text;
    return { key, message: { ...base, who: "host", text: words } };
  }
  const steer = { actor: row.actor, text: row.text, data };
  const sent = sentPicturesOf({ kind: "steer", id: row.seq }, steerPictures(steer));
  const files = sentFilesOf(steerFiles(steer));
  const typed = steerTyped(steer);
  const words = redactObserveText((files ? typed : spanWords(steer)) ?? row.text);
  return {
    key,
    message: {
      ...base,
      who: "captain",
      text: words,
      ...(sent ? { sent } : {}),
      ...(files && typed !== undefined ? { files, words } : {}),
    },
  };
}
