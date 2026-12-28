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

async function call(longerWait = true, receive?: (pcm: Buffer, wait?: number) => void) {
  const detector = model.detector();
  const streams: {
    events: VoiceEvents;
    audio: Buffer[];
    closed: boolean;
    wait: number | undefined;
  }[] = [];
  const results: string[] = [];
  const cuts: number[] = [];
  const playback: Buffer[] = [];
  const ended: string[] = [];
  const attempts: number[] = [];
  let offline = false;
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
    events: {
      audio(pcm) {
        playback.push(pcm);
      },
      cut() {
        cuts.push(Date.now());
      },
      heard() {},
      said() {},
      work() {},
      usage() {},
      closed(how) {
        ended.push(how);
      },
    },
    open: async (carry, events) => {
      attempts.push(Date.now());
      if (offline) throw new Error("Network unreachable");
      const stream = { events, audio: [] as Buffer[], closed: false, wait: carry?.holdPauseMs };
      streams.push(stream);
      return {
        longerWait,
        sendAudio(pcm) {
          stream.audio.push(pcm);
          receive?.(pcm, stream.wait);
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
  return {
    session,
    send,
    current,
    cuts,
    playback,
    results,
    ended,
    attempts,
    network(down: boolean) {
      offline = down;
    },
    scored: () => read,
    audio: () => Buffer.concat(current().audio),
  };
}

describe("holding a spoken message", () => {
  it("withholds a long pause and gives the speaker a fresh pause to continue even after quiet before the press", async () => {
    const { session, send, audio } = await call();
    try {
      await send(start);
      await send(room.subarray(0, frameBytes * 7));
      const before = audio();
      session.setHold?.(true);
      await send(room);
      await vi.advanceTimersByTimeAsync(12_000);
      expect(audio().equals(before)).toBe(true);
      session.setHold?.(false);
      expect(audio().equals(before)).toBe(true);
      await send(room.subarray(0, frameBytes * 6));
      // Six more tenths after seven before Hold would finish a one-second
      // turn at xAI if all the post-release quiet went straight through.
      expect(audio().length - start.length).toBeLessThan(
        (REALTIME_LONGER_SILENCE_MS * VOICE_INPUT_RATE * 2) / 1000,
      );
      // The next word starts near the end of a piece, before two complete
      // windows can clear the detector's speech threshold.
      const lead = room.subarray(0, frameBytes * 0.8);
      await send(Buffer.concat([lead, continuation]));
      const resumed = audio().subarray(before.length);
      const word = resumed.indexOf(continuation.subarray(0, frameBytes * 7));
      expect(word).toBeGreaterThanOrEqual(0);
      expect(before.length - start.length + word).toBeLessThan(
        (REALTIME_LONGER_SILENCE_MS * VOICE_INPUT_RATE * 2) / 1000,
      );
    } finally {
      session.close();
    }
  });

  it.each(["Standard", "Longer"])(
    "keeps the first piece after a 600 ms pause on %s and restores the ordinary wait",
    async (wait) => {
      const { session, send, current, audio } = await call(wait === "Longer");
      try {
        await send(start);
        await send(speech.subarray(6 * frameBytes, 12 * frameBytes));
        session.setHold?.(true);
        await send(room);
        const onset = room.subarray(0, frameBytes * 0.8);
        await send(Buffer.concat([onset, continuation]));
        const spoken = audio();
        expect(spoken.includes(continuation.subarray(0, frameBytes * 7))).toBe(true);
        expect(current().wait).toBeGreaterThan(1_500);
        session.setHold?.(false);
        await send(continuation);
        const before = audio().length;
        const pause = wait === "Longer" ? REALTIME_LONGER_SILENCE_MS : 500;
        await vi.advanceTimersByTimeAsync(pause - 1);
        expect(audio().length).toBe(before);
        await vi.advanceTimersByTimeAsync(201);
        expect(audio().length - before).toBeGreaterThanOrEqual(
          ((current().wait ?? 0) * frameBytes) / frameMs,
        );
        current().events.taken?.("both");
        current().events.audio(Buffer.alloc(4800));
        await vi.advanceTimersByTimeAsync(6_000);
        expect(current().wait).toBeUndefined();
      } finally {
        session.close();
      }
    },
  );

  it.each([
    // Exercise a press on the detector's falling edge and one after it.
    // The first socket can only protect turns it has not already taken.
    { wait: "Standard", pause: 500 },
    { wait: "Standard", pause: 600 },
    { wait: "Standard", pause: 800 },
    { wait: "Longer", pause: REALTIME_LONGER_SILENCE_MS },
  ])(
    "does not finish the provider's $wait pause ($pause ms) on the next word after a late press",
    async ({ wait, pause }) => {
      // In the recording these pieces are entirely room tone. Count them at
      // the receiving end, independently of when Silero stops hearing speech.
      const tone = room.subarray(0, frameBytes * 10);
      const next = continuation;
      let quiet = 0;
      let taken = false;
      const { session, send, audio } = await call(wait === "Longer", (pcm, effectiveWait) => {
        for (let at = 0; at < pcm.length; at += frameBytes) {
          const piece = pcm.subarray(at, at + frameBytes);
          quiet = tone.includes(piece) ? quiet + piece.length : 0;
          if (quiet >= ((effectiveWait ?? pause) * frameBytes) / frameMs) taken = true;
        }
      });
      try {
        await send(start);
        await send(tone.subarray(0, (pause / frameMs - 1) * frameBytes));
        session.setHold?.(true);
        await send(tone);
        await send(next);
        expect(taken).toBe(false);
        expect(audio().includes(next)).toBe(true);
      } finally {
        session.close();
      }
    },
  );

  it("keeps the word and room to spare after Mute already sent most of a pause", async () => {
    const { session, send, audio, current } = await call();
    try {
      await send(start);
      await send(Buffer.alloc(9 * frameBytes));
      session.setHold?.(true);
      await send(room);
      const onset = room.subarray(0, frameBytes / 5);
      await send(Buffer.concat([onset, continuation]));
      const wire = audio().subarray(start.length);
      const word = wire.indexOf(continuation.subarray(0, frameBytes * 7));
      expect(word).toBeGreaterThanOrEqual(9 * frameBytes);
      expect(word + frameBytes).toBeLessThan(
        ((current().wait ?? REALTIME_LONGER_SILENCE_MS) * frameBytes) / frameMs,
      );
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
      const held = replay.indexOf(continuation.subarray(0, frameBytes * 7));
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
      const quiet = audio().subarray(spoken.length);
      expect(quiet.some(Boolean)).toBe(false);
      expect(quiet.length).toBeGreaterThanOrEqual(
        ((current().wait ?? REALTIME_LONGER_SILENCE_MS) * frameBytes) / frameMs,
      );
      expect(results).toEqual([]);
      current().events.taken?.("colors");
      expect(results).toEqual(["The build is ready."]);
    } finally {
      session.close();
    }
  });

  it("keeps a burst in order when another piece arrives during detection after release", async () => {
    const { session, send, scored, audio } = await call();
    try {
      await send(start);
      session.setHold?.(true);
      session.setHold?.(false);
      session.sendAudio(continuation.subarray(0, frameBytes));
      const first = scored();
      session.sendAudio(continuation.subarray(frameBytes, 2 * frameBytes));
      session.sendAudio(Buffer.alloc(frameBytes));
      await first;
      const last = continuation.subarray(2 * frameBytes, 3 * frameBytes);
      session.sendAudio(last);
      await scored();
      expect(
        audio().equals(
          Buffer.concat([
            start,
            continuation.subarray(0, 2 * frameBytes),
            Buffer.alloc(frameBytes),
            last,
          ]),
        ),
      ).toBe(true);
    } finally {
      session.close();
    }
  });

  it("replays the closing quiet too when the voice moves before it takes a muted release", async () => {
    const { session, send, current, audio } = await call();
    try {
      await send(start);
      session.setHold?.(true);
      await send(Buffer.alloc(VOICE_INPUT_RATE * 2));
      session.setHold?.(false);
      await vi.advanceTimersByTimeAsync(REALTIME_LONGER_SILENCE_MS + 200);
      const before = audio();
      const first = current();
      first.events.ending?.();
      await vi.advanceTimersByTimeAsync(200);
      expect(current() === first).toBe(false);
      const replay = audio();
      expect(replay.subarray(0, before.length).equals(before)).toBe(true);
      expect(replay.subarray(start.length).some(Boolean)).toBe(false);
      expect(replay.length - start.length).toBeGreaterThanOrEqual(
        ((current().wait ?? REALTIME_LONGER_SILENCE_MS) * frameBytes) / frameMs,
      );
    } finally {
      session.close();
    }
  });

  it("retains the turn and speech during a failed replacement without replaying it twice", async () => {
    const { session, send, current, network, audio, ended } = await call();
    try {
      await send(start);
      session.setHold?.(true);
      network(true);
      const first = current();
      first.events.closed("provider-closed", { code: 1006 });
      await vi.advanceTimersByTimeAsync(0);
      expect(ended).toEqual([]);
      await send(continuation);
      network(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(current() === first).toBe(false);
      const replay = audio();
      expect(replay.indexOf(start)).toBe(0);
      expect(replay.lastIndexOf(start)).toBe(0);
      expect(replay.includes(continuation.subarray(0, frameBytes * 7))).toBe(true);
    } finally {
      session.close();
    }
  });

  it("finishes reconnecting after release even if another replacement fails before the turn is taken", async () => {
    const { session, send, current, network, ended, audio } = await call();
    try {
      await send(start);
      session.setHold?.(true);
      network(true);
      current().events.closed("provider-closed", { code: 1006 });
      session.setHold?.(false);
      await vi.advanceTimersByTimeAsync(1_200);
      expect(ended).toEqual([]);
      network(false);
      await vi.advanceTimersByTimeAsync(1_000);
      const released = audio();
      expect(released.subarray(0, start.length).equals(start)).toBe(true);
      expect(released.length - start.length).toBeGreaterThanOrEqual(
        ((current().wait ?? REALTIME_LONGER_SILENCE_MS) * frameBytes) / frameMs,
      );
      expect(released.subarray(start.length).some(Boolean)).toBe(false);
      const previous = current();
      previous.events.closed("provider-closed", { code: 1006 });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(ended).toEqual([]);
      expect(current() === previous).toBe(false);
      expect(audio().equals(released)).toBe(true);
      current().events.taken?.("complete");
      current().events.closed("provider-closed", { code: 1006 });
      expect(ended).toEqual(["provider-closed"]);
    } finally {
      session.close();
    }
  });

  it("backs off and ends a broken connection even if each replacement opens before breaking", async () => {
    const { session, send, current, attempts, ended } = await call();
    try {
      await send(start);
      session.setHold?.(true);
      const delays: number[] = [];
      for (let n = 0; n < 10 && !ended.length; n++) {
        const broke = Date.now();
        current().events.closed("provider-closed", { code: 1006 });
        await vi.advanceTimersByTimeAsync(10_000);
        const next = attempts[n + 1];
        if (next !== undefined) delays.push(next - broke);
      }
      expect(delays[1]).toBeGreaterThan(0);
      expect(delays.at(-1)).toBeGreaterThan(delays[1] ?? 0);
      expect(ended).toHaveLength(1);
      expect(attempts.length).toBeGreaterThan(2);
      expect(attempts.length).toBeLessThan(11);
    } finally {
      session.close();
    }
  });

  it.each(["before", "during"])(
    "lets the provider decide whether a sound %s the reply to a held message interrupts it",
    async (when) => {
      const { session, send, current, cuts, audio } = await call();
      try {
        session.setHold?.(true);
        await send(start);
        session.setHold?.(false);
        await vi.advanceTimersByTimeAsync(1_200);
        const answering = current();
        answering.events.taken?.("first");
        if (when === "during") answering.events.audio(speech);
        await send(continuation);
        expect(cuts).toHaveLength(0);
        expect(answering.closed).toBe(false);
        expect(audio().includes(continuation)).toBe(true);
        if (when === "before") answering.events.audio(speech);
        answering.events.cut();
        await vi.advanceTimersByTimeAsync(0);
        expect(cuts).toHaveLength(1);
        expect(answering.closed).toBe(true);
        expect(current().wait).toBeUndefined();
        expect(audio().equals(continuation)).toBe(true);
      } finally {
        session.close();
      }
    },
  );

  it.each(["before Hold", "after Hold", "after held speech"])(
    "protects Standard speech when a silent response ends %s",
    async (when) => {
      const { session, send, current, audio } = await call(false);
      try {
        const { events } = current();
        events.taken?.("move");
        events.provider?.({ type: "response.created" });
        if (when !== "before Hold") session.setHold?.(true);
        if (when === "after held speech") await send(start);
        events.provider?.({ type: "response.done" });
        if (when === "before Hold") session.setHold?.(true);
        if (when !== "after held speech") await send(start);
        await vi.advanceTimersByTimeAsync(0);
        expect(current().wait).toBe(2_500);
        expect(audio().equals(start)).toBe(true);
      } finally {
        session.close();
      }
    },
  );

  it("keeps the spoken work result queued behind a silent response", async () => {
    const { session, send, current, playback } = await call(false);
    try {
      const { events } = current();
      events.taken?.("build");
      events.provider?.({ type: "response.created" });
      events.work({ id: "build", request: "Check the build." });
      session.sendResult("build", "The build passed.", true);
      events.provider?.({ type: "response.done" });
      session.setHold?.(true);
      await send(start);
      events.provider?.({ type: "response.created" });
      events.audio(speech);
      events.provider?.({ type: "response.done" });
      expect(Buffer.concat(playback).equals(speech)).toBe(true);
      await vi.advanceTimersByTimeAsync(5_000);
      await send(continuation);
      expect(current().wait).toBe(2_500);
    } finally {
      session.close();
    }
  });

  it.each(["requested", "starting", "playing"])(
    "keeps a %s reply when Hold hears speech without a provider cut",
    async (state) => {
      const { session, send, current, cuts, audio } = await call();
      try {
        const answering = current();
        if (state === "requested") session.tellEarlier("Is it ready?", "The build passed.", true);
        else if (state === "starting") answering.events.provider?.({ type: "response.created" });
        else answering.events.audio(speech);
        session.setHold?.(true);
        await send(start);
        expect(cuts).toHaveLength(0);
        expect(answering.closed).toBe(false);
        expect(audio().equals(start)).toBe(true);
        if (state === "requested") answering.events.provider?.({ type: "response.created" });
        if (state !== "playing") answering.events.audio(speech);
        answering.events.provider?.({ type: "response.done" });
        await send(continuation);
        expect(answering.closed).toBe(false);
        expect(cuts).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(5_000);
        await send(start);
        expect(answering.closed).toBe(true);
        expect(current().wait).toBeGreaterThan(1_500);
        expect(audio().equals(Buffer.concat([start, continuation, start]))).toBe(true);
        expect(cuts).toHaveLength(0);
      } finally {
        session.close();
      }
    },
  );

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
