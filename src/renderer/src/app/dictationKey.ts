import {
  dictationKeyCode,
  dictationKeyHoldsShortcuts,
  type MouseButtonPress,
} from "@shared/dictation";
import { flushSync } from "react-dom";
import { anyCallOn, canHoldMessage } from "../call/callController";
import { CallKey } from "../call/callKey";
import { useShellStore } from "./store";

/** A press released sooner is a tap; one held this long is a hold. */
const HOLD_MS = 250;

type Press = {
  at: number;
  /** This press stopped a tapped recording, so its release starts nothing. */
  stoppingToggle: boolean;
  /** The key also holds shortcuts, so another key with it ends the press. */
  holdsShortcuts: boolean;
  /** Pending until the press is a hold; then the hold starts the recording. */
  untilHold: ReturnType<typeof setTimeout> | null;
};

/**
 * The saved dictation key while dictation is on: the one key a field that
 * keeps its keys from the window lets on to `followDictationKey`, so it
 * records into that field (docs/composer.md, "Voice").
 */
export function isDictationKey(event: Pick<KeyboardEvent, "code">): boolean {
  const dictation = useShellStore.getState().dictation;
  return dictation?.enabled === true && event.code === dictationKeyCode(dictation);
}

/** The press the dictation key is in, dropped when a click takes the key (`dictationKeyTakenByPointer`). */
let takenByPointer: (() => void) | null = null;

/**
 * A click made with the dictation key held, such as a ⌥-click on a card's
 * minus with right ⌥ (INF-4002), was the key's other use: what its press
 * recorded is dropped, and its release starts nothing.
 */
export function dictationKeyTakenByPointer(): void {
  takenByPointer?.();
}

/**
 * The saved dictation key works as a tap toggle or a hold, only while the
 * window's page has focus (D-10; docs/composer.md, "Voice"). A release
 * after a long hold accepts; a release after a tap leaves capture on; a new
 * press during a tapped recording stops it, and its release opens nothing.
 * After the recording guard ended a tapped recording, the next press is
 * that stop too; a press held across the guard ends at its release.
 *
 * Right ⌥ records the moment it goes down. Right ⌘ and right ⌃ also hold
 * shortcuts, so their press waits: released sooner than HOLD_MS it is a tap,
 * held that long alone it is a hold, and another key pressed with it first
 * makes the press that key's shortcut, which runs with nothing recording.
 * Another key after a hold began drops what it recorded, except Escape,
 * which drops it itself (App.tsx). A key the window takes before the page
 * (`onTaken`) is another key too, and so is the window losing focus: the
 * page hears neither, nor the dictation key coming up after them.
 *
 * A saved mouse button past the fifth dictates in place of the key, heard
 * from the main process (`onMouseButton`) and followed as right ⌥ is: it
 * records the moment it goes down, and every key is another key to it.
 *
 * During a call the key is the call's (../call/callKey): a press begun on
 * the call never starts a recording, even one the call ends under.
 */
export function followDictationKey(): () => void {
  let press: Press | null = null;
  const callKey = new CallKey(HOLD_MS);
  const forget = () => {
    if (press?.untilHold) clearTimeout(press.untilHold);
    // A press that ends, however it ends, was the stop the guard waited for.
    if (press) useShellStore.getState().endVoiceLimitStop();
    press = null;
  };
  const withAnotherKey = (dropsRecording: boolean) => {
    if (!press?.holdsShortcuts) return;
    const { untilHold, stoppingToggle } = press;
    forget();
    // Committed now, so the key itself meets the main message as it is
    // with no recording: writable, and taking Enter.
    if (!untilHold && !stoppingToggle && dropsRecording)
      flushSync(() => useShellStore.getState().abandonRecording());
  };
  const down = (event: KeyboardEvent) => {
    const store = useShellStore.getState();
    if (store.pickingDictationKey) return;
    if (event.code === "AltRight" && canHoldMessage()) {
      event.preventDefault();
      forget();
      if (!event.repeat && !event.shiftKey && !event.ctrlKey && !event.metaKey)
        callKey.down(true, true);
      return;
    }
    if (!store.dictation?.enabled) {
      forget();
      return;
    }
    const key = dictationKeyCode(store.dictation);
    if (event.code !== key) return;
    event.preventDefault();
    begin(event.repeat, dictationKeyHoldsShortcuts(key));
  };
  /** The key or the saved mouse button went down. */
  const begin = (repeat: boolean, holdsShortcuts: boolean) => {
    const store = useShellStore.getState();
    if (anyCallOn()) {
      forget();
      if (!repeat) callKey.down(holdsShortcuts);
      return;
    }
    if (callKey.pressed) return;
    if (repeat || press !== null) return;
    press = {
      at: performance.now(),
      stoppingToggle: store.recording || store.voiceLimitStop,
      holdsShortcuts,
      untilHold: null,
    };
    if (store.voiceLimitStop) store.endVoiceLimitStop();
    else if (press.stoppingToggle) store.acceptRecording();
    else if (!press.holdsShortcuts) store.startRecording();
    else {
      const held = press;
      held.untilHold = setTimeout(() => {
        held.untilHold = null;
        useShellStore.getState().startRecording();
      }, HOLD_MS);
    }
  };
  // Before any field hears the other key, so it finds no recording there.
  const another = (event: KeyboardEvent) => {
    if (event.code === "AltRight" && canHoldMessage()) return;
    const dictation = useShellStore.getState().dictation;
    if (dictation && event.code === dictationKeyCode(dictation)) return;
    callKey.drop();
    if (press) withAnotherKey(event.key !== "Escape");
  };
  const up = (event: KeyboardEvent) => {
    const store = useShellStore.getState();
    if (event.code === "AltRight" && callKey.pressed && canHoldMessage()) {
      event.preventDefault();
      callKey.up();
      return;
    }
    if (!store.dictation?.enabled || store.pickingDictationKey) {
      callKey.drop();
      forget();
      return;
    }
    if (event.code !== dictationKeyCode(store.dictation)) return;
    event.preventDefault();
    end();
  };
  /** The key or the saved mouse button came up. */
  const end = () => {
    const store = useShellStore.getState();
    if (callKey.pressed) {
      callKey.up();
      return;
    }
    const ended = press;
    press = null;
    if (ended) store.endVoiceLimitStop();
    if (!ended || ended.stoppingToggle) return;
    if (ended.untilHold) {
      // A tap: talking starts, and stays on until the next press.
      clearTimeout(ended.untilHold);
      store.startRecording();
    } else if (performance.now() - ended.at >= HOLD_MS) store.acceptRecording(true);
  };
  const mouse = ({ button, down: pressed }: MouseButtonPress) => {
    const store = useShellStore.getState();
    if (pressed) {
      if (store.pickingDictationKey) return;
      if (!store.dictation?.enabled) forget();
      else if (button === store.dictation.mouseButton) begin(false, false);
      return;
    }
    if (!store.dictation?.enabled || store.pickingDictationKey) {
      callKey.drop();
      forget();
      return;
    }
    if (button === store.dictation.mouseButton) end();
  };
  const elsewhere = () => {
    callKey.drop();
    withAnotherKey(true);
  };
  takenByPointer = () => {
    callKey.drop();
    if (!press) return;
    const { untilHold, stoppingToggle } = press;
    forget();
    if (!untilHold && !stoppingToggle) useShellStore.getState().abandonRecording();
  };
  window.addEventListener("keydown", down);
  window.addEventListener("keydown", another, true);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", elsewhere);
  const stopTaken = window.infinitary.keyboard.onTaken(elsewhere);
  const stopMouse = window.infinitary.keyboard.onMouseButton(mouse);
  return () => {
    callKey.drop();
    forget();
    takenByPointer = null;
    window.removeEventListener("keydown", down);
    window.removeEventListener("keydown", another, true);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", elsewhere);
    stopTaken();
    stopMouse();
  };
}
