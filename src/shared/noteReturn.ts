import { z } from "zod";
import { TAKE_BACK_WINDOW_MS } from "./takeBack.ts";

/**
 * How long after a press of Got it its revert icon and its command stay up:
 * a message's take back keeps the same minute (docs/composer.md, "Bringing
 * back a note"). The closed note's own Bring back has no limit, so the core
 * never refuses a note for its age.
 */
export const NOTE_UNDO_WINDOW_MS = TAKE_BACK_WINDOW_MS;

/** A message one press of Got it marked answered, with the acceptance the press replaced. */
export const acceptedAskSchema = z.strictObject({
  ask: z.string(),
  before: z.strictObject({ card: z.string(), at: z.number() }).optional(),
});
export type AcceptedAsk = z.infer<typeof acceptedAskSchema>;

/**
 * What a press of Got it recorded besides closing its note, kept with the
 * press so bringing the note back reverses exactly that: the messages it
 * marked answered.
 */
export const gotItRecordSchema = z.strictObject({
  accepted: z.array(acceptedAskSchema),
});
export type GotItRecord = z.infer<typeof gotItRecordSchema>;

/** `card` is the card now up that shows the note: itself, or an automation's card listing it. */
export const bringBackNoteResultSchema = z.object({
  card: z.string().optional(),
  refusal: z.string().optional(),
});
export type BringBackNoteResult = z.infer<typeof bringBackNoteResultSchema>;
