import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openQuietVoice, QUIET_MS } from "./quietSession";
import { loadSpeechModel, type SpeechModel, speechModelPath } from "./speechDetector";
import { REALTIME_LONGER_SILENCE_MS, VOICE_INPUT_RATE, type VoiceEvents } from "./voiceSession";

/**
 * The approved Hold design: no pause sends an unfinished thought. The fixtures
 * are the spoken stretches on either side of the measured pause in the public
 * reading and the room tone in tests/fixtures/sound/README.md.
 */
const root = join(__dirname, "..", "..", "..");
const frameMs = 100;
const frameBytes = (VOICE_INPUT_RATE * 2 * frameMs) / 1000;
function recording(name: string) {
  const wav = readFileSync(join(root, "tests/fixtures/sound", `${name}-16k.wav`));
  const at = wav.indexOf("data", 12, "latin1");
  return wav.subarray(at + 8, at + 8 + wav.readUInt32LE(at + 4));
}
const speech = recording("speech");
const start = speech.subarray(0, frameBytes * 6);
const continuation = speech.subarray(frameBytes * 20, frameBytes * 29);
const room = recording("room-tone");
let model: SpeechModel;
beforeAll(async () => {
  const loaded = await loadSpeechModel(
    speechModelPath({ packaged: false, appDir: root, resourcesDir: "" }),
  );
  if (!loaded) throw Error("The shipped call detector did not load");
  model = loaded;
});
// ONNX completes inference on setImmediate, which must run while the call clock is still.
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"],
  });
});
afterEach(() => {
  vi.useRealTimers();
});

async function call() {
  const detector = model.detector();
  const streams: { events: VoiceEvents; audio: Buffer[]; closed: boolean }[] = [];
  const results: string[] = [];
  let read: Promise<boolean> | undefined;
  const session = await openQuietVoice({
    limits: {},
    canHold: true,
    detector: {
      hears(pcm) {
        read = detector.hears(pcm);
        return read;
      },
    },
    events: { audio() {}, cut() {}, heard() {}, said() {}, work() {}, usage() {}, closed() {} },
    open: async (_, events) => {
      const stream = { events, audio: [] as Buffer[], closed: false };
      streams.push(stream);
      return {
        sendAudio(pcm) {
          stream.audio.push(pcm);
        },
        setCard() {},
        sendText(text) {
          results.push(text);
        },
        sendResult(_, text) {
          results.push(text);
        },
        tellEarlier(_, text) {
          results.push(text);
        },
        close() {
          stream.closed = true;
        },
      };
    },
  });
  async function send(pcm: Buffer) {
    for (let at = 0; at < pcm.length; at += frameBytes) {
      vi.advanceTimersByTime(frameMs);
      session.sendAudio(pcm.subarray(at, at + frameBytes));
      await read;
    }
    await vi.advanceTimersByTimeAsync(0);
  }
  const current = () => {
    const stream = streams.at(-1);
    if (!stream) throw new Error("No voice session opened");
    return stream;
  };
  return { session, send, current, results, audio: () => Buffer.concat(current().audio) };
}

describe("holding a spoken message", () => {
  it("withholds a long pause and gives the speaker a fresh pause to continue even after quiet before the press", async () => {
    const { session, send, audio } = await call();
    try {
      await send(start);
      await send(room.subarray(0, frameBytes * 5));
      const before = audio();
      session.setHold?.(true);
      await send(room);
      await vi.advanceTimersByTimeAsync(12_000);
      expect(audio().equals(before)).toBe(true);
      session.setHold?.(false);
      expect(audio().equals(before)).toBe(true);
      await send(room.subarray(0, frameBytes * 8));
      // Eight more tenths after five before Hold would finish a one-second
      // turn at xAI if all the post-release quiet went straight through.
      expect(audio().length - start.length).toBeLessThan(
        (REALTIME_LONGER_SILENCE_MS * VOICE_INPUT_RATE * 2) / 1000,
      );
      await send(continuation);
      const resumed = audio().subarray(before.length);
      expect(resumed.includes(continuation.subarray(frameBytes * 2, frameBytes * 7))).toBe(true);
      // Forwarding a lead-in of room tone can finish a nearly complete pause.
      expect(
        resumed.subarray(0, frameBytes).equals(room.subarray(frameBytes * 7, frameBytes * 8)),
      ).toBe(false);
    } finally {
      session.close();
    }
  });

  it("replays the beginning and the words spoken while held when the quiet session sleeps", async () => {
    const { session, send, current, audio } = await call();
    try {
      await send(start);
      session.setHold?.(true);
      await send(room.subarray(0, frameBytes * 10));
      await send(continuation);
      await send(room.subarray(0, frameBytes * 10));
      const first = current();
      await vi.advanceTimersByTimeAsync(QUIET_MS + 1_000);
      expect(first.closed).toBe(true);
      await send(room);
      expect(current() === first).toBe(true);
      await send(start);
      expect(current() !== first).toBe(true);
      const replay = audio();
      const earlier = replay.indexOf(start.subarray(frameBytes, frameBytes * 5));
      const held = replay.indexOf(continuation.subarray(frameBytes * 2, frameBytes * 7));
      expect(earlier).toBeGreaterThanOrEqual(0);
      expect(held).toBeGreaterThan(earlier);
      expect(replay.lastIndexOf(start.subarray(frameBytes, frameBytes * 5))).toBeGreaterThan(held);
    } finally {
      session.close();
    }
  });

  it("keeps the opening words of a held message past a minute of speech when the provider moves", {
    timeout: 20_000,
  }, async () => {
    const { session, send, current, audio } = await call();
    try {
      await send(start);
      session.setHold?.(true);
      for (let n = 0; n < 68; n++) await send(continuation);
      const first = current();
      first.events.ending?.();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(current() !== first).toBe(true);
      expect(audio().includes(start.subarray(frameBytes, frameBytes * 5))).toBe(true);
    } finally {
      session.close();
    }
  });

  it("keeps a message after a broken socket and withholds Mute’s silence until a full pause after release", async () => {
    const { session, send, current, audio, results } = await call();
    try {
      session.setHold?.(true);
      await send(start);
      const spoken = audio();
      expect(spoken.length).toBeGreaterThan(0);
      const first = current();
      first.events.closed("provider-closed", { code: 1006 });
      await vi.advanceTimersByTimeAsync(0);
      expect(current() === first).toBe(false);
      session.sendText?.("The build is ready.");
      await send(Buffer.alloc(VOICE_INPUT_RATE * 2));
      expect(audio().equals(spoken)).toBe(true);
      session.setHold?.(false);
      await vi.advanceTimersByTimeAsync(REALTIME_LONGER_SILENCE_MS - 1);
      expect(audio().equals(spoken)).toBe(true);
      await vi.advanceTimersByTimeAsync(201);
      expect(
        audio()
          .subarray(spoken.length)
          .equals(Buffer.alloc(VOICE_INPUT_RATE * 2)),
      ).toBe(true);
      expect(results).toEqual([]);
      current().events.taken?.("colors");
      expect(results).toEqual(["The build is ready."]);
    } finally {
      session.close();
    }
  });

  it("speaks a waiting answer after an empty hold without needing a voice turn", async () => {
    const { session, results, send } = await call();
    try {
      session.setHold?.(true);
      await send(room);
      session.tellEarlier("Is it ready?", "The build is ready.", true);
      expect(results).toEqual([]);
      session.setHold?.(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(results).toEqual(["The build is ready."]);
    } finally {
      session.close();
    }
  });

  it("releases a waiting spoken result on the provider taking the turn, not on the second press", async () => {
    const { session, send, current, results } = await call();
    try {
      await send(start);
      session.setHold?.(true);
      session.tellEarlier("Check the latest build.", "The latest build passed.", true);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(results).toEqual([]);
      session.setHold?.(false);
      await send(continuation);
      expect(results).toEqual([]);
      current().events.taken?.("spoken-colors");
      expect(results).toEqual(["The latest build passed."]);
    } finally {
      session.close();
    }
  });
});
