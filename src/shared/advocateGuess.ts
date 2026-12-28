import { z } from "zod";
import * as m from "./i18n/messages.generated";

/**
 * The choice the captain's advocate expects them to make, drawn as one small mark on a card
 * (docs/card-authoring.md, "The advocate's mark"). A separate program guesses and writes the marks
 * file; the app only reads it, so nothing here may press, fill in or send anything.
 */

/** The contract change that brings the switch, the marks and a past card's version (`advocate-guess.md`). */
export const ADVOCATE_GUESS_CHANGE = "advocate-guess";

/** The most the marks file may hold; a larger one draws nothing. */
export const ADVOCATE_MARKS_MAX_BYTES = 1_000_000;

/** The mark's own pink in each mode, in no color theme's tokens, so it never reads as one of the app's own states. */
export const ADVOCATE_COLORS = { dark: "#ff8fc8", light: "#b8297a" } as const;

export const advocateMarkSchema = z.object({
  cardId: z.string(),
  /** The exact version guessed: another version of the same card draws nothing. */
  offerId: z.string(),
  /** How sure the guess is, for the whole card. */
  percent: z.number().int().min(0).max(100),
  notSure: z.boolean(),
  /** One row for each guessed value, by the control's name and the option's value. */
  fields: z.array(z.object({ field: z.string(), value: z.string() })),
  /** The guessed footer button's action id. */
  action: z.string().optional(),
});
export type AdvocateMark = z.infer<typeof advocateMarkSchema>;

/** The switch and, while it is on, every mark. Off carries none, so no window can keep one. */
export const advocateGuessViewSchema = z.object({
  on: z.boolean(),
  marks: z.array(advocateMarkSchema),
});
export type AdvocateGuessView = z.infer<typeof advocateGuessViewSchema>;

const fileSchema = z.object({
  version: z.literal(1),
  marks: z.array(
    z
      .object({
        card_id: z.string().min(1),
        offer_id: z.string().min(1),
        percent: advocateMarkSchema.shape.percent,
        not_sure: z.boolean(),
        fields: z.array(z.object({ field: z.string().min(1), value: z.string() })),
        action: z.string().min(1).optional(),
      })
      .transform(
        ({ card_id, offer_id, percent, not_sure, fields, action }): AdvocateMark => ({
          cardId: card_id,
          offerId: offer_id,
          percent,
          notSure: not_sure,
          fields,
          ...(action === undefined ? {} : { action }),
        }),
      ),
  ),
});

/** The marks a file's text holds; one entry out of shape and none is drawn, since the rest may be wrong too. */
export function advocateMarksIn(text: string): AdvocateMark[] {
  try {
    const parsed = fileSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.marks : [];
  } catch {
    return [];
  }
}

/** The mark for exactly this version of this card; the last entry stands when a version has two. */
export function advocateMarkFor(
  view: AdvocateGuessView,
  cardId: string,
  offerId: string | undefined,
): AdvocateMark | undefined {
  if (!view.on || offerId === undefined) return undefined;
  return view.marks.findLast((mark) => mark.cardId === cardId && mark.offerId === offerId);
}

/** What a mark reads out and shows on rest; the percent only where the mark shows it. */
export function advocateMarkWords(mark: AdvocateMark, counted: boolean): string {
  if (!counted) return mark.notSure ? m.cardAdvocateMarkNotSure() : m.cardAdvocateMark();
  const percent = String(mark.percent);
  return mark.notSure
    ? m.cardAdvocateMarkNotSurePercent({ percent })
    : m.cardAdvocateMarkPercent({ percent });
}
