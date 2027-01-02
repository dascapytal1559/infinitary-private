import type { MouseButtonPress } from "@shared/dictation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Listening, voiceController } from "../voice/voiceController";
import { followDictationKey } from "./dictationKey";
import { useShellStore } from "./store";
import { resetShell, settle } from "./storeTestKit";

/**
 * A saved mouse button past the fifth, which the main process hears, dictates
 * in place of the key through the real dictation key and store
 * (docs/composer.md, "Voice").
 */

const state = () => useShellStore.getState();

let keys: Record<string, Array<(event: unknown) => void>>;
let mouse: ((press: MouseButtonPress) => void) | undefined;
let listening: Listening | null;
let transcribed: { resolve: (text: string | null) => void } | undefined;
let clock = 0;
let stopKey: () => void;

const press = async (button: number, down: boolean, at: number) => {
  clock = at;
  mouse?.({ button, down });
  await settle();
};
const key = async (type: "keydown" | "keyup", at: number) => {
  clock = at;
  for (const handler of keys[type] ?? [])
    handler({ code: "AltRight", key: "Alt", repeat: false, preventDefault() {} });
  await settle();
};

beforeEach(() => {
  keys = {};
  listening = null;
  transcribed = undefined;
  vi.stubGlobal("window", {
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      keys[type] ??= [];
      keys[type].push(handler);
    },
    removeEventListener: () => {},
    infinitary: {
      voice: { micAccess: async () => ({ access: "granted" }) },
      keyboard: {
        onTaken: () => () => {},
        onMouseButton: (listener: (press: MouseButtonPress) => void) => {
          mouse = listener;
          return () => {
            mouse = undefined;
          };
        },
      },
    },
  });
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.spyOn(voiceController, "start").mockImplementation(async (opened) => {
    listening = opened;
  });
  vi.spyOn(voiceController, "finish").mockImplementation(
    () =>
      new Promise<string | null>((resolve) => {
        transcribed = { resolve };
      }),
  );
  vi.spyOn(voiceController, "abandon").mockImplementation(() => {});
  useShellStore.setState({
    view: "home",
    dictation: { enabled: true, key: "AltRight", mouseButton: 6 },
    voiceSupported: true,
    voiceModelReady: true,
    firstRun: null,
    firstRunSettled: true,
    inputText: "",
    inputCaret: 0,
  });
  stopKey = followDictationKey();
});

afterEach(() => {
  stopKey();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetShell();
});

describe("a saved mouse button", () => {
  it("talks from its press until its release, and its words go in", async () => {
    await press(6, true, 0);
    expect(state().recording).toBe(true);
    expect(listening).not.toBeNull();

    await press(6, false, 2_000);
    transcribed?.resolve("Ship it Friday.");
    await settle();
    expect(state()).toMatchObject({ recording: false, inputText: "Ship it Friday. " });
  });

  it("leaves the key it replaced and the other mouse buttons recording nothing", async () => {
    await key("keydown", 0);
    await key("keyup", 2_000);
    await press(7, true, 3_000);
    await press(7, false, 5_000);
    expect(state().recording).toBe(false);
    expect(voiceController.start).not.toHaveBeenCalled();
  });
});
