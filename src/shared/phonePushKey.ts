import { z } from "zod";

/**
 * The Apple push key the computer signs direct pushes with (docs/phone-push.md,
 * "Direct pushes"): the `.p8` text from developer.apple.com, its key id and
 * the team id. The window sends it once; nothing returns it.
 */
export const phonePushKeySetSchema = z.strictObject({
  /** The `.p8` file's text, PEM of a P-256 private key. */
  p8: z.string().min(1).max(4096),
  /** The key's ten-character id. */
  keyId: z.string().regex(/^[A-Z0-9]{10}$/),
  /** The developer team's ten-character id. */
  teamId: z.string().regex(/^[A-Z0-9]{10}$/),
});
export type PhonePushKeySet = z.infer<typeof phonePushKeySetSchema>;

/** What Settings shows of it: whether this computer can keep one, and whether one is kept. */
export const phonePushKeyViewSchema = z.strictObject({
  /** Set only on the answer to a Keep that the computer refused because the text is not a P-256 key Apple takes. */
  refused: z.literal(true).optional(),
  available: z.boolean(),
  kept: z.boolean(),
});
export type PhonePushKeyView = z.infer<typeof phonePushKeyViewSchema>;
