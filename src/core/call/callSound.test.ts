import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { appendFile, open } from "node:fs/promises";
import { join } from "node:path";
import type { CallLive } from "@shared/liveVoice";
import { GROK_VOICE_MODEL, LIVE_VOICE_APPROVAL_VERSION } from "@shared/liveVoice";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type AppDatabase, openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { CallSounds } from "./callSounds";
import { Calls } from "./calls";
import { CallTurns } from "./callTurns";
import { CallWords } from "./callWords";
import { LiveVoiceModels } from "./liveVoiceModels";
import { VoiceStandIn } from "./voiceStandIn";

/**
 * INF-1149, from the captain's words: "What was the thing you said earlier
 * about warehousing the calls in Infinitary?", and their answer "Words and
 * both voices: replay the whole call". Every sound here is made up.
 */

const FRAMES_MS = 16;
const HEAD = 44;
const T0 = Date.UTC(2026, 11, 28, 9);
const DAY = 24 * 60 * 60_000;
const CALL = "0f0e0d0c-1111-4222-8333-444455556666";

let db: AppDatabase;
let dir: string;
let settings: SettingsStore;
let sounds: CallSounds;

const store = (more: Partial<ConstructorParameters<typeof CallSounds>[0]> = {}) =>
  new CallSounds({
    db,
    dir,
    on: () => settings.keepsCallSound(),
    changed: () => {},
    ...more,
  });

beforeEach(() => {
  db = openInMemoryDatabase();
  dir = join(scratchDir("call-sound-"), "calls");
  settings = new SettingsStore(db);
  settings.setKeepsCallSound(true);
  sounds = store();
});

/** What a player reads of a call's file: the header's own facts, and each side's samples. */
function wav(callId: string, from = dir) {
  const bytes = readFileSync(join(from, `${callId}.wav`));
  const data = bytes.subarray(HEAD);
  const side = (at: number) =>
    Array.from({ length: Math.floor(data.length / 4) }, (_, frame) =>
      data.readInt16LE(frame * 4 + at),
    );
  return {
    head: {
      form: `${bytes.toString("latin1", 0, 4)} ${bytes.toString("latin1", 8, 12)}`,
      sides: bytes.readUInt16LE(22),
      rate: bytes.readUInt32LE(24),
      bits: bytes.readUInt16LE(34),
    },
    /** How much sound the header says there is, and how much there is. */
    says: { file: bytes.readUInt32LE(4) + 8, data: bytes.readUInt32LE(40) },
    holds: { file: bytes.length, data: data.length },
    captain: side(0),
    voice: side(2),
  };
}

/** The milliseconds at which a side starts and stops sounding, over quiet longer than 50 ms. */
function stretches(samples: number[]): [number, number][] {
  const found: [number, number][] = [];
  for (const [frame, sample] of samples.entries()) {
    if (sample === 0) continue;
    const at = frame / FRAMES_MS;
    const last = found.at(-1);
    if (last && at - last[1] < 50) last[1] = at;
    else found.push([at, at]);
  }
  return found.map(([from, to]) => [Math.round(from), Math.round(to)]);
}

/** The captain speaking for `ms`. */
const mic = (ms: number) => Buffer.alloc(ms * FRAMES_MS * 2, 1);

/** The least a sample of speech reads, to the stand-in for the speech detector. */
const SPEAKS = 1_000;

/** The voice's 24 kHz speech for `ms`: a tone of `hz`. */
function tone(ms: number, hz: number): Buffer {
  const pcm = Buffer.alloc(ms * 48);
  for (let i = 0; i < pcm.length / 2; i += 1)
    pcm.writeInt16LE(Math.round(8_000 * Math.sin((2 * Math.PI * hz * i) / 24_000)), i * 2);
  return pcm;
}

/** Leaves the call a word, as every call with a line in Conversation has. */
function say(callId: string, startedAt: number, text = "Is the phone fix out?") {
  const turns = new CallTurns(`${callId}.`);
  const recorder = new CallWords(db, () => {}).record(callId, startedAt);
  for (const event of [
    { at: 0, kind: "heard", text, item: "i1" },
    { at: 1_000, kind: "end" },
  ] as const)
    recorder.take(
      event,
      turns,
      turns.step(event).map((turn) => turn.key),
    );
}

describe("a call's sound file, on a clock the test moves", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: T0 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const at = (ms: number) => vi.setSystemTime(T0 + ms);
  /** A whole call with one spoken phrase, kept as an ended call is. */
  async function keep(callId: string, startedAt: number) {
    vi.setSystemTime(startedAt);
    const call = sounds.record(callId, startedAt);
    say(callId, startedAt);
    vi.setSystemTime(startedAt + 200);
    const pcm = mic(200);
    call.heard(pcm);
    call.sent(pcm);
    await call.close();
  }

  it("holds each side where it sounded, however unevenly it came", async () => {
    const call = sounds.record(CALL, T0);
    say(CALL, T0);
    // The captain speaks from 1.0 to 1.6 s; a slow connection hands over the last half at once.
    for (const [ms, count] of [
      [1_100, 1],
      [1_200, 1],
      [1_300, 1],
      [1_640, 3],
    ] as const) {
      at(ms);
      for (let i = 0; i < count; i += 1) {
        const pcm = mic(100);
        call.heard(pcm);
        call.sent(pcm);
      }
    }
    // The voice sends two seconds of a 1 kHz tone in one moment, and plays it from there.
    at(2_000);
    for (let sent = 0; sent < 2_000; sent += 250) call.said(tone(250, 1_000));
    at(5_000);
    await call.close();

    const file = wav(CALL);
    expect(file.head).toEqual({ form: "RIFF WAVE", sides: 2, rate: 16_000, bits: 16 });
    expect(file.says).toEqual(file.holds);
    expect(file.captain).toHaveLength(5_000 * FRAMES_MS);
    const [spoke, ...others] = stretches(file.captain);
    expect(others).toEqual([]);
    expect(spoke?.[0]).toBeGreaterThanOrEqual(950);
    expect(spoke?.[0]).toBeLessThanOrEqual(1_050);
    expect((spoke?.[1] ?? 0) - (spoke?.[0] ?? 0)).toBe(600);
    const [played] = stretches(file.voice);
    expect(played?.[0]).toBe(2_000);
    expect(played?.[1]).toBeGreaterThan(3_990);
    // Still 1 kHz: a second of it turns from negative to positive a thousand times.
    const second = file.voice.slice(2_500 * FRAMES_MS, 3_500 * FRAMES_MS);
    const turns = second.filter((v, i) => v >= 0 && (second[i - 1] ?? 0) < 0).length;
    expect(Math.abs(turns - 1_000)).toBeLessThanOrEqual(1);
  });

  it("leaves out what the voice had not said yet when it was cut", async () => {
    const call = sounds.record(CALL, T0);
    say(CALL, T0);
    at(1_000);
    call.said(tone(6_000, 500));
    at(2_500);
    call.cut();
    at(4_000);
    call.said(tone(500, 500));
    at(6_000);
    await call.close();

    const played = stretches(wav(CALL).voice);
    expect(played).toHaveLength(2);
    expect(played[0]).toEqual([1_000, 2_500]);
    expect(played[1]?.[0]).toBe(4_000);
  });

  it("keeps a muted stretch as silence, with what follows at its own time", async () => {
    const call = sounds.record(CALL, T0);
    say(CALL, T0);
    for (const ms of [600, 700, 3_100, 3_200]) {
      at(ms);
      const pcm = mic(100);
      call.heard(pcm);
      call.sent(pcm);
    }
    at(3_500);
    await call.close();
    expect(stretches(wav(CALL).captain)).toEqual([
      [500, 700],
      [3_000, 3_200],
    ]);
  });

  it("plays after a crash, once the next start gave it a header that fits", async () => {
    const call = sounds.record(CALL, T0);
    say(CALL, T0);
    const path = join(dir, `${CALL}.wav`);
    for (let ms = 100; ms <= 4_000; ms += 100) {
      vi.advanceTimersByTime(100);
      const pcm = mic(100);
      call.heard(pcm);
      call.sent(pcm);
      if (ms % 1_000 === 0) await new Promise((resolve) => setTimeout(resolve, 30));
    }
    // The app went here: nothing closed the file, and one write got no header after it.
    const before = wav(CALL).holds.data / 4 / FRAMES_MS;
    expect(before).toBeGreaterThanOrEqual(2_000);
    await appendFile(path, Buffer.alloc(100 * FRAMES_MS * 4 + 3, 1));

    sounds = store();
    await sounds.sweep();
    const file = wav(CALL);
    expect(file.says).toEqual(file.holds);
    expect(file.holds.data).toBe((before + 100) * FRAMES_MS * 4);
    expect((await sounds.lines()).get(CALL)).toEqual({ plays: true, incomplete: true });
    expect(new CallWords(db, () => {}).words(CALL)).toHaveLength(1);
    await call.close();
  });

  it("goes after 30 days while its words stay, with the app left open", async () => {
    const [older, newer] = [CALL, CALL.replace("0f0e", "aaaa")];
    await keep(older, T0 - 29.5 * DAY);
    await keep(newer, T0 - 28 * DAY);
    vi.setSystemTime(T0);
    let look = () => {};
    sounds = store({
      every: (_ms, run) => {
        look = run;
        return () => {};
      },
    });
    sounds.start();
    await vi.waitFor(() =>
      expect(readdirSync(dir).sort()).toEqual([`${older}.wav`, `${newer}.wav`]),
    );

    vi.setSystemTime(T0 + DAY);
    look();
    await vi.waitFor(() => expect(readdirSync(dir)).toEqual([`${newer}.wav`]));
    await vi.waitFor(async () => expect([...(await sounds.lines()).keys()]).toEqual([newer]));
    const words = new CallWords(db, () => {});
    expect(words.list(0).map((call) => call.callId)).toEqual([older, newer]);
  });

  it("follows the switch as it stands when a call starts, and keeps what was kept", async () => {
    await keep(CALL, T0);
    settings.setKeepsCallSound(false);
    await keep(CALL.replace("0f0e", "aaaa"), T0 + DAY);
    expect(readdirSync(dir)).toEqual([`${CALL}.wav`]);
  });

  // The approval screen: "A call's sound is kept only while Keep the sound of calls is on".
  it("keeps no more of a call once the switch goes off in it, even when it goes on again", async () => {
    const call = sounds.record(CALL, T0);
    say(CALL, T0);
    /** Both sides, sounding without a pause to `until`. */
    const talk = async (from: number, until: number) => {
      for (let ms = from + 100; ms <= until; ms += 100) {
        vi.advanceTimersByTime(100);
        const pcm = mic(100);
        call.heard(pcm);
        call.sent(pcm);
        call.said(tone(100, 500));
        if (ms % 1_000 === 0) await new Promise((resolve) => setTimeout(resolve, 30));
      }
    };
    await talk(0, 4_000);
    settings.setKeepsCallSound(false);
    await sounds.switchedOff();
    const atOff = readFileSync(join(dir, `${CALL}.wav`));
    expect(atOff.length).toBeGreaterThan(HEAD + 2_000 * FRAMES_MS * 4);
    await talk(4_000, 7_000);
    settings.setKeepsCallSound(true);
    await talk(7_000, 10_000);
    await call.close();

    expect(readFileSync(join(dir, `${CALL}.wav`)).equals(atOff)).toBe(true);
    const file = wav(CALL);
    expect(file.says).toEqual(file.holds);
    expect((await sounds.lines()).get(CALL)).toEqual({ plays: true, incomplete: true });
  });

  it("keeps what was written before a write failed, and says it is incomplete", async () => {
    let full = false;
    sounds = store({
      create: async (path) => {
        const file = await open(path, "wx+");
        const write = file.write.bind(file) as (...args: unknown[]) => Promise<unknown>;
        // What Node answers when the disk is full.
        file.write = ((...args: unknown[]) =>
          full
            ? Promise.reject(Object.assign(new Error("no space left"), { code: "ENOSPC" }))
            : write(...args)) as typeof file.write;
        return file;
      },
    });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const call = sounds.record(CALL, T0);
    say(CALL, T0);
    for (let ms = 100; ms <= 6_000; ms += 100) {
      vi.advanceTimersByTime(100);
      const pcm = mic(100);
      call.heard(pcm);
      call.sent(pcm);
      if (ms % 1_000 === 0) await new Promise((resolve) => setTimeout(resolve, 30));
      if (ms === 3_500) full = true;
    }
    await call.close();

    expect((await sounds.lines()).get(CALL)).toEqual({ plays: true, incomplete: true });
    const file = wav(CALL);
    expect(file.says).toEqual(file.holds);
    expect(file.captain.length).toBeGreaterThanOrEqual(1_900 * FRAMES_MS);
    expect(warned.mock.calls).toEqual([["call sound was not saved (ENOSPC)"]]);
    warned.mockRestore();
  });

  it("says so when no file could be made at all", async () => {
    // A file stands where the folder would.
    writeFileSync(dir, "");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    await keep(CALL, T0);
    expect((await sounds.lines()).get(CALL)).toEqual({ plays: false, incomplete: true });
    warned.mockRestore();
  });

  it("goes with Delete and with a purge, from calls still going too", async () => {
    const [ended, purged, going] = ["bbbb", "cccc", "dddd"].map((id) =>
      CALL.replace("0f0e", id),
    ) as [string, string, string];
    await keep(ended, T0);
    await keep(purged, T0);
    /** A call mid-way, with a second in its file and more to come. */
    const midway = async (callId: string) => {
      const startedAt = Date.now();
      const call = sounds.record(callId, startedAt);
      say(callId, startedAt);
      const speak = async () => {
        for (let ms = 0; ms < 3_000; ms += 100) {
          vi.advanceTimersByTime(100);
          const pcm = mic(100);
          call.heard(pcm);
          call.sent(pcm);
        }
        await new Promise((resolve) => setTimeout(resolve, 30));
      };
      await speak();
      expect(existsSync(join(dir, `${callId}.wav`))).toBe(true);
      return { call, speak };
    };

    const first = await midway(CALL);
    await sounds.delete(CALL);
    await sounds.delete(ended);
    await first.speak();
    await first.call.close();
    expect(readdirSync(dir)).toEqual([`${purged}.wav`]);

    const second = await midway(going);
    expect(await sounds.purge()).toEqual([]);
    await second.speak();
    await second.call.close();
    expect(existsSync(dir)).toBe(false);
    expect(db.prepare("SELECT COUNT(*) FROM call_sounds").pluck().get()).toBe(0);
  });

  it("names no file outside its folder", async () => {
    await keep(CALL, T0);
    const outside = join(dir, "..", "secret.wav");
    writeFileSync(outside, "not a call's");
    await expect(sounds.piece("../secret", 0)).rejects.toThrow();
    await sounds.delete("../secret");
    expect(existsSync(outside)).toBe(true);
  });
});

describe("a call through the app's own call service", { timeout: 20_000 }, () => {
  let standIn: VoiceStandIn;
  let calls: Calls;
  let words: CallWords;
  let heard: CallLive[];

  /** Calls whose session closes once nobody has spoken for `quietMs`. */
  async function serve(quietMs: number): Promise<void> {
    const grokUrl = await standIn.start();
    settings.setLiveVoice({
      version: 1,
      pick: { source: "xai", model: GROK_VOICE_MODEL },
      approvals: { xai: LIVE_VOICE_APPROVAL_VERSION },
    });
    words = new CallWords(db, () => {});
    heard = [];
    const none = async () => ({ ok: false as const, why: "no-key" as const });
    calls = new Calls({
      voices: new LiveVoiceModels({
        settings,
        keys: {
          has: () => false,
          available: () => true,
          set: async () => {},
          remove: async () => {},
          models: none,
          token: none,
        },
        grokAccounts: () => [{ id: "grok", enabled: true, kind: "subscription_oauth" }],
        bindGrok: async () => ({
          isUsingOAuth: () => true,
          getAuth: async () => ({ auth: { apiKey: "grok-sign-in-token" } }),
        }),
        grokUrl,
        bedrock: {
          accounts: () => [],
          place: async () => undefined,
          connect: () => () => Promise.reject(new Error("no Bedrock account")),
        },
        openAi: { accounts: () => [], socket: () => Promise.reject(new Error("no OpenAI key")) },
        openRouter: { accounts: () => [], key: async () => undefined },
        geminiUrl: "http://127.0.0.1:9",
        recordUsage: () => {},
        // `speechDetector.test.ts` owns what the real one hears.
        speech: async () => ({ hears: async (pcm) => pcm.readInt16LE(0) >= SPEAKS }),
        quietTimes: { quietMs, moveLookMs: 0, moveByMs: 0 },
      }),
      firstMate: { converse: async (turn) => turn.onAsk("ask-1"), spokenOnCall: () => {} },
      card: () => undefined,
      onEvent: () => () => {},
      recordUsage: () => {},
      words,
      sounds,
    });
  }

  beforeEach(() => {
    standIn = new VoiceStandIn();
  });
  afterEach(async () => {
    await standIn.stop();
  });

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function start(): Promise<string> {
    const started = await calls.start(
      {},
      { hear: (live) => heard.push(live), onGone: () => {}, turns: true, messageHold: true },
    );
    if (!started.started) throw new Error(`call did not start: ${started.reason}`);
    return started.callId;
  }

  /** The microphone for `ms`, a piece as each ends; each piece carries its own `value`, so the test can find it. */
  async function speak(callId: string, ms: number, value: number, each = 100): Promise<string[]> {
    const pieces: string[] = [];
    for (let done = 0; done < ms; done += each) {
      await wait(each);
      const pcm = Buffer.alloc(each * FRAMES_MS * 2);
      for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(value, i);
      pieces.push(pcm.toString("base64"));
      calls.audio(callId, pieces.at(-1) as string);
    }
    return pieces;
  }

  const ended = (callId: string) =>
    vi.waitFor(async () => expect((await sounds.lines()).get(callId)).toBeDefined(), {
      timeout: 5_000,
    });

  it("plays each phrase at the time its words say", async () => {
    await serve(20_000);
    const callId = await start();
    await speak(callId, 400, 0);
    await speak(callId, 900, 3_000);
    await speak(callId, 300, 0);
    standIn.takesTurn("i1");
    // The provider writes the words out well after they were said.
    await wait(700);
    standIn.hears("Is the phone fix out yet?", "i1");
    await wait(200);
    standIn.say("Yes, it went out at five, and there is more to tell.", 5);
    await wait(900);
    standIn.talkOver();
    await wait(300);
    calls.end(callId);
    await ended(callId);

    const file = wav(callId);
    expect((await sounds.lines()).get(callId)).toEqual({ plays: true, incomplete: false });
    const [question, answer] = words.words(callId);
    expect([question?.who, answer?.who, answer?.cut]).toEqual(["captain", "voice", true]);
    const [spoke] = stretches(file.captain);
    const [played, ...after] = stretches(file.voice);
    // The plan's own bound: within a third of a second of the written time.
    expect(Math.abs((spoke?.[0] ?? 0) - (question?.atMs ?? 0))).toBeLessThan(333);
    expect(Math.abs((played?.[0] ?? 0) - (answer?.atMs ?? 0))).toBeLessThan(333);
    expect(after).toEqual([]);
    // Five seconds came at once; it was cut about one second in.
    expect((played?.[1] ?? 0) - (played?.[0] ?? 0)).toBeLessThan(1_300);
  });

  it("holds the sound the voice model was sent, once, and nothing it was not", async () => {
    await serve(300);
    const callId = await start();
    await speak(callId, 300, 4_000);
    standIn.hears("Is the phone fix out yet?");
    // Nobody speaks: the provider's session closes, and quiet pieces are held, then let go.
    await vi.waitFor(() => expect(standIn.closes).toBe(1), { timeout: 5_000 });
    // A room's hum the detector does not take for speech, far longer than the session's hold.
    await speak(callId, 1_500, 40);
    await speak(callId, 400, 5_000);
    await vi.waitFor(() => expect(standIn.urls).toHaveLength(2), { timeout: 5_000 });
    await wait(300);
    calls.end(callId);
    await ended(callId);

    const sent = standIn.received
      .filter((message) => message.type === "input_audio_buffer.append")
      .map((message) => Buffer.from(String(message.audio), "base64"));
    const held = (value: number) => wav(callId).captain.filter((sample) => sample === value).length;
    const given = (value: number) => sent.filter((pcm) => pcm.readInt16LE(0) === value).length;
    expect(held(4_000)).toBe(300 * FRAMES_MS);
    expect(given(5_000)).toBeGreaterThanOrEqual(4);
    expect(held(5_000)).toBe(400 * FRAMES_MS);
    // The hum's last moment went along with the speech; the second before it reached nobody.
    expect(given(40)).toBeLessThan(15);
    expect(held(40)).toBe(given(40) * 100 * FRAMES_MS);
  });

  // The goal: the file "holds only what the home received and sent to the voice model". A window's
  // pieces last 128 ms, so the 200 ms Hold sends from before the first word starts inside one.
  it("holds no more of the moment before a held message than the voice model was sent", async () => {
    await serve(20_000);
    const callId = await start();
    calls.hold(callId, true);
    await speak(callId, 640, 40, 128);
    await speak(callId, 384, 5_000, 128);
    standIn.hears("Is the phone fix out yet?");
    await wait(300);
    calls.end(callId);
    await ended(callId);

    const samples = standIn.received
      .filter((message) => message.type === "input_audio_buffer.append")
      .flatMap((message) => {
        const pcm = Buffer.from(String(message.audio), "base64");
        return Array.from({ length: pcm.length / 2 }, (_, i) => pcm.readInt16LE(i * 2));
      });
    const { captain } = wav(callId);
    const first = captain.indexOf(40);
    const count = (of: number[], value: number) => of.filter((sample) => sample === value).length;
    expect(count(samples, 40)).toBe(200 * FRAMES_MS);
    expect(count(captain, 40)).toBe(200 * FRAMES_MS);
    expect(captain.slice(first, first + 200 * FRAMES_MS).every((sample) => sample === 40)).toBe(
      true,
    );
    expect(captain[first + 200 * FRAMES_MS]).toBe(5_000);
    expect(count(captain, 5_000)).toBe(384 * FRAMES_MS);
  });
});
