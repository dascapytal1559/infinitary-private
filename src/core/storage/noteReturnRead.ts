import { ANSWER_DONE_LABEL, NOTE_DONE_ACTION_ID } from "@shared/cardLeave";
import { cardActionPayloadSchema } from "@shared/cards";
import type { GotItRecord } from "@shared/noteReturn";
import { RUN_CARD_PREFIX } from "../orchestrator/cardIds";
import type { AppDatabase } from "./db";
import { prepared } from "./statements";

/** The captain's Got it that keeps a note closed now. */
export type ClosingGotIt = {
  /** The press's observation; absent on a note closed before presses were kept. */
  press?: string;
  /** What the press recorded besides the close; absent on a press from before it was kept. */
  gotIt?: GotItRecord;
};

// A row saved before `resolved_how` spells a note's Got it and an answer's Done alike, as `close`;
// the press of its own lifecycle tells them apart.
// i18n-exempt: SQL, never shown to a person
const CLOSED_NOTE = `SELECT c.actions_json, o.id AS press, o.payload_json FROM cards AS c
  LEFT JOIN card_observations AS o ON o.seq = (SELECT MAX(p.seq) FROM card_observations AS p
    WHERE p.card_id = c.id AND p.lifecycle_id = c.lifecycle_id AND p.kind = 'action')
  WHERE c.id = ? AND c.resolved_at IS NOT NULL
    AND (c.resolved_how = 'note-read' OR (c.resolved_how IS NULL AND c.chosen_action = 'close'))`;

// i18n-exempt: SQL, never shown to a person
const REVERSED = `SELECT 1 FROM card_observations
  WHERE card_id = ? AND kind = 'availability' AND json_extract(payload_json, '$.undoes') = ? LIMIT 1`;

// i18n-exempt: SQL, never shown to a person
const UNDOES = `SELECT json_extract(payload_json, '$.undoes') AS press FROM card_observations
  WHERE card_id = ? AND lifecycle_id = ? AND kind = 'availability'
    AND json_extract(payload_json, '$.undoes') IS NOT NULL LIMIT 1`;

// i18n-exempt: SQL, never shown to a person
const RETURNED_OFFER = `SELECT json_extract(payload_json, '$.offeredAt') AS at FROM card_observations
  WHERE card_id = ? AND offer_id = ? AND kind = 'availability'
    AND json_extract(payload_json, '$.offeredAt') IS NOT NULL LIMIT 1`;

type ClosedRow = { actions_json: string; press: string | null; payload_json: string | null };

/**
 * The press the captain may reverse on this card: an ordinary note, closed
 * with Got it and closed still. Done on a saved answer, a decision and every
 * other ending answer nothing here. An automation's card is drawn from the
 * asks it lists, so it is never brought back by itself.
 */
export function closingGotIt(db: AppDatabase, cardId: string): ClosingGotIt | undefined {
  if (cardId.startsWith(RUN_CARD_PREFIX)) return undefined;
  const row = prepared(db, CLOSED_NOTE).get(cardId) as ClosedRow | undefined;
  if (row?.actions_json !== "[]") return undefined;
  const read = row.payload_json
    ? cardActionPayloadSchema.safeParse(JSON.parse(row.payload_json))
    : undefined;
  const payload = read?.success ? read.data : undefined;
  if (payload?.actionId === NOTE_DONE_ACTION_ID && payload.label === ANSWER_DONE_LABEL)
    return undefined;
  return {
    ...(row.press ? { press: row.press } : {}),
    ...(payload?.gotIt ? { gotIt: payload.gotIt } : {}),
  };
}

/** Whether the captain brought the note back, reversing this press of Got it. */
export function gotItReversed(db: AppDatabase, cardId: string, press: string): boolean {
  return prepared(db, REVERSED).get(cardId, press) !== undefined;
}

/** The press of Got it a card's current opening reversed, when the captain brought it back. */
export function reversedGotIt(
  db: AppDatabase,
  cardId: string,
  lifecycleId: string,
): string | undefined {
  const row = prepared(db, UNDOES).get(cardId, lifecycleId) as { press: string } | undefined;
  return row?.press;
}

/** When the words of an offer a note's return made were last offered before it; undefined for any other offer. */
export function returnedOfferAt(
  db: AppDatabase,
  cardId: string,
  offerId: string,
): number | undefined {
  const row = prepared(db, RETURNED_OFFER).get(cardId, offerId) as { at: number } | undefined;
  return row?.at;
}
