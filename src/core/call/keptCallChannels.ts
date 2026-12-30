import type { CoreServices } from "../coreServices";

/** What each call left, its words and its sound (FORK.md, "Call words" and "Call sound"). */
export function keptCallChannels(
  services: Pick<CoreServices, "callSounds" | "callWords" | "settings">,
) {
  return {
    "inf:calls:list": async (since: number) => {
      const sounds = await services.callSounds.lines();
      return {
        calls: services.callWords.list(since).map((call) => {
          const sound = sounds.get(call.callId);
          return sound ? { ...call, sound } : call;
        }),
      };
    },
    "inf:calls:words": (callId: string) => ({ pieces: services.callWords.words(callId) }),
    "inf:calls:sound": (callId: string, offset: number) =>
      services.callSounds.piece(callId, offset),
    "inf:calls:delete": async (callId: string) => {
      // The sound first: one that refuses leaves the line, and its Delete, to try again from.
      await services.callSounds.delete(callId);
      services.callWords.delete(callId);
      return { ok: true as const };
    },
    "inf:settings:live-voice:sound": () => ({ on: services.settings.keepsCallSound() }),
    "inf:settings:live-voice:sound:set": async ({ on }: { on: boolean }) => {
      services.settings.setKeepsCallSound(on);
      if (!on) await services.callSounds.switchedOff();
      return { on: services.settings.keepsCallSound() };
    },
  };
}
