import { z } from "zod";
import type { CardFileSaved } from "./cardFiles";
import type { FileViewAnswer } from "./fileViewer";

/**
 * The words of the captain's calls with the first mate, as the first mate's
 * computer keeps them for Conversation (docs/live-voice/kept-words.md), and
 * what a call's line says of its sound (docs/live-voice/kept-sound.md).
 */

export const callIdSchema = z.string().min(1).max(64);

/** One call that left words, for its folded line. */
export const keptCallSchema = z.object({
  callId: callIdSchema,
  /** When the call started, epoch milliseconds. */
  startedAt: z.number(),
  /** How long the call had run when it last kept words, in milliseconds. */
  lengthMs: z.number(),
  /** How many pieces it kept, so an open line knows when to read again. */
  pieces: z.number().int(),
  /**
   * Its sound, once the call is over: whether there is a file to play, and
   * whether some of the call is missing from it. Absent when none is kept.
   */
  sound: z.object({ plays: z.boolean(), incomplete: z.boolean() }).optional(),
});
export type KeptCall = z.infer<typeof keptCallSchema>;

/** One side's words in one stretch of a call. */
export const keptCallPieceSchema = z.object({
  who: z.enum(["captain", "voice"]),
  text: z.string(),
  /** Since the call started, in milliseconds. */
  atMs: z.number(),
  /** The captain talked over the voice before it finished these words. */
  cut: z.literal(true).optional(),
});
export type KeptCallPiece = z.infer<typeof keptCallPieceSchema>;

/** What a window's `conversation` namespace adds for them (`windowApi.ts`). */
export type CallWordsApi = {
  /** The calls that left words from `since` on; 0 asks for them all. */
  calls: (since: number) => Promise<{ calls: KeptCall[] }>;
  /** One call's words, both sides in order. */
  callWords: (callId: string) => Promise<{ pieces: KeptCallPiece[] }>;
  /** Opens one call's sound in the file viewer. */
  viewCallSound: (callId: string) => Promise<FileViewAnswer>;
  /** Saves one call's sound into this computer's Downloads. */
  saveCallSound: (callId: string) => Promise<CardFileSaved>;
  /** Removes one call's words and sound for good. */
  deleteCall: (callId: string) => Promise<{ ok: true }>;
  /** The kept words changed: read them again. */
  onCalls: (listener: () => void) => () => void;
};
