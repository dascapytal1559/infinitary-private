import { dictationKeyCap } from "@shared/dictation";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  endCall,
  toggleMessageHold,
  toggleMute,
  useCallStore,
  useSharedCall,
} from "../call/callController";
import { endOtherCall, useCallElsewhere } from "../call/callElsewhere";
import { thisDesktop } from "../design/core/desktop";
import type { CallFace, OtherCallFace } from "../design/voice/CallControls";
import type { VoiceInputProps } from "../design/voice/VoiceInput";
import { callRefusal, otherCallEndRefusal } from "./composer";
import { useCommandKeys } from "./keyHints";
import { callFirstMate } from "./shellCommands";
import { useShellStore } from "./store";

/**
 * The call on now as its controls draw it, or null while none is: this
 * page's own, or the one another page of this program holds, whose End and
 * Mute reach that page (docs/live-voice/one-call-in-every-page.md).
 */
export function useCallFace(): CallFace | null {
  const own = useCallStore(
    useShallow((s) => ({
      state: s.state,
      liveAt: s.liveAt,
      muted: s.muted,
      holding: s.holding,
      heldOpen: s.heldOpen,
      working: s.working > 0,
    })),
  );
  const shared = useSharedCall((s) => s.call);
  const endKeys = useCommandKeys("call.toggle");
  const holdKeys = useCommandKeys("call.hold");
  const muteKeys = useCommandKeys("call.mute");
  // The holder counts the time on its own clock; this page's starts elsewhere (`performance.timeOrigin`).
  const { state, liveAt, muted, holding, heldOpen, working } =
    own.state === "idle" && shared
      ? {
          state: shared.state,
          liveAt: shared.liveSince === null ? null : shared.liveSince - performance.timeOrigin,
          muted: shared.muted,
          holding: shared.holding,
          heldOpen: shared.heldOpen,
          working: shared.working > 0,
        }
      : own;
  if (state !== "connecting" && state !== "live") return null;
  return {
    state,
    liveAt,
    muted,
    heldOpen,
    working,
    onEnd: endCall,
    onMute: toggleMute,
    ...(state === "live" && holding !== undefined
      ? { holding, onHold: toggleMessageHold, holdKeys }
      : {}),
    endKeys,
    muteKeys,
  };
}

/** A call on another device as its controls draw it, or null while none is or one is on here. */
export function useOtherCallFace(): OtherCallFace | null {
  const call = useCallElsewhere();
  const endKeys = useCommandKeys("call.toggle");
  const endOff = useShellStore(otherCallEndRefusal);
  if (!call) return null;
  return {
    words: call.device
      ? m.uiCallOtherDevice({ device: call.device })
      : m.uiCallOtherDeviceUnnamed(),
    onEnd: endOtherCall,
    endOff,
    endKeys,
  };
}

/** What the message box offers and shows of a call. */
export function useMessageBoxCall(): NonNullable<VoiceInputProps["call"]> {
  const face = useCallFace();
  const other = useOtherCallFace();
  const keys = useCommandKeys("call.toggle");
  const dictation = useShellStore((s) => s.dictation);
  const mutedWords = useMemo(
    () =>
      dictation?.enabled && dictation.mouseButton !== undefined
        ? m.uiCallMutedMouse({ number: formatNumber(dictation.mouseButton) })
        : dictation?.enabled && !(face?.holding !== undefined && dictation.key === "AltRight")
          ? m.uiCallMutedKey({ key: dictationKeyCap(dictation.key, thisDesktop().keys) })
          : m.uiCallMuted(),
    [dictation, face?.holding],
  );
  const refused = useShellStore((s) => callRefusal(s) !== null);
  return { onCall: refused ? null : callFirstMate, keys, face, other, mutedWords };
}
