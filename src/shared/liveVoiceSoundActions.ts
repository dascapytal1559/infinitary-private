import { z } from "zod";
import type { ActionLine } from "./actions";

/**
 * The catalog line for keeping the sound of calls
 * (docs/live-voice/kept-sound.md): the request Settings → Intelligence →
 * Live voice sends, on the captain's ask. Playing and deleting a call's sound
 * stay the captain's, in Conversation.
 */
export const liveVoiceSoundLines = {
  "live-voice-sound": {
    area: "intelligence",
    tier: "asked",
    change: "inf:settings:live-voice:sound:set",
    current: "inf:settings:live-voice:sound",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Keep the sound of the captain's calls, or stop keeping it, when asked. While on, from the next call each one is kept as one file with both voices on the first mate's computer for 30 days, and plays from its line in Conversation. Turning it off also stops keeping a call going on now, which keeps only its sound so far. The sound already kept stays, and the captain deletes it there with a call's words.",
    toRequest: (v) => [v],
    readValue: (c) => c as { on: boolean },
    // i18n-exempt: an operation's saved title, written in English like every catalog line's done
    done: (v) => (v.on ? "keep the sound of calls" : "stop keeping the sound of calls"),
  },
} as const satisfies Record<string, ActionLine>;
