import { z } from "zod";

/**
 * Where one account stands for the next crewmate, as Settings and the
 * phone's Intelligence page draw it (docs/quota.md, "An account's score").
 * Only the home works it out, by the rule that picks accounts; a window or a
 * phone draws what this says and never ranks. An account that serves nothing
 * now, such as a paused or signed-out one, has no entry.
 */
export const accountScoreSchema = z.object({
  /** The computer that runs work the account is on; absent for the home's own. */
  deviceId: z.string().optional(),
  accountId: z.string(),
  /**
   * The highest score any of its models would get; absent when there is
   * none to rank by: no current reading, or held back for the first mate.
   */
  score: z.number().nonnegative().optional(),
  /** The account a new ordinary task on that computer would get. */
  next: z.literal(true).optional(),
  /** Near the first mate's reserve, so another account takes crew work. */
  keptForFirstMate: z.literal(true).optional(),
  /** Its allowance is used up, by its reading or by the provider's own refusal. */
  spent: z.literal(true).optional(),
  /** No level uses its models: only a task that names one gets this account. */
  namedOnly: z.literal(true).optional(),
  /** The allowance the score comes from, by its window's id on the account's reading. */
  windowId: z.string().optional(),
  /** The running and just-placed tasks counted against it. */
  tasks: z.number().int().nonnegative(),
  /** The percentage points those tasks set aside of that allowance. */
  points: z.number().nonnegative(),
  /** A different score its models with an allowance of their own get, by that window's id. */
  others: z
    .array(
      z.object({
        windowId: z.string(),
        score: z.number().nonnegative(),
        /** No level uses those models. */
        namedOnly: z.literal(true).optional(),
      }),
    )
    .optional(),
});
export type AccountScore = z.infer<typeof accountScoreSchema>;

/**
 * A score as it is read: one decimal below 10, whole from 10. Rounding comes
 * first, so 9.96 is 10 and never 10.0. Two scores that read alike are the
 * same to a person, so the home compares them this way too.
 */
export function shownScore(score: number): { value: number; decimals: 0 | 1 } {
  const tenths = Math.round(score * 10) / 10;
  if (tenths === 0) return { value: 0, decimals: 0 };
  return tenths < 10 ? { value: tenths, decimals: 1 } : { value: Math.round(score), decimals: 0 };
}
