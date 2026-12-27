import type { FmEvent } from "@shared/events";
import type { CallLive } from "@shared/liveVoice";
import { GROK_VOICE_MODEL, LIVE_VOICE_APPROVAL_VERSION } from "@shared/liveVoice";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type AppDatabase, openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { Calls } from "./calls";
import { type CallTurnEvent, CallTurns } from "./callTurns";
import { CallWords } from "./callWords";
import { LiveVoiceModels } from "./liveVoiceModels";
import { VoiceStandIn } from "./voiceStandIn";

/**
 * INF-1148, from the captain's words: "our transcription and prompts will be
 * warehoused in the same way we warehouse our text transcriptions on our
 * OpenSuperWhisper". Each test runs the real call service and Grok Voice
 * adapter against a stand-in for xAI's realtime address.
 */

let standIn: VoiceStandIn;
let db: AppDatabase;
let words: CallWords;
let calls: Calls;
let heard: CallLive[];
let asked: { text: string; callTurn?: string }[];
let broadcast: (event: FmEvent) => void;

beforeEach(async () => {
  standIn = new VoiceStandIn();
  const grokUrl = await standIn.start();
  db = openInMemoryDatabase();
  const settings = new SettingsStore(db);
  settings.setLiveVoice({
    version: 1,
    pick: { source: "xai", model: GROK_VOICE_MODEL },
    approvals: { xai: LIVE_VOICE_APPROVAL_VERSION },
  });
  words = new CallWords(db, () => {});
  heard = [];
  asked = [];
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
    }),
    firstMate: {
      converse: async (turn) => {
        asked.push(turn);
        turn.onAsk(`ask-${asked.length}`);
      },
      spokenOnCall: () => {},
    },
    card: () => undefined,
    onEvent: (hear) => {
      broadcast = hear;
      return () => {};
    },
    recordUsage: () => {},
    words,
  });
});

afterEach(async () => {
  await standIn.stop();
});

async function until<T>(read: () => T | undefined | false, what: string): Promise<T> {
  for (let tries = 0; tries < 600; tries += 1) {
    const value = read();
    if (value !== undefined && value !== false) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`never saw ${what}`);
}

async function startCall(phone = false): Promise<string> {
  const started = await calls.start(
    {},
    { hear: (live) => heard.push(live), onGone: () => {}, turns: true, phone },
  );
  if (!started.started) throw new Error(`call did not start: ${started.reason}`);
  return started.callId;
}

/** Every kept piece of the call, as `who: words`. */
const kept = (callId: string) =>
  words.words(callId).map((piece) => `${piece.who}: ${piece.text}${piece.cut ? " [cut]" : ""}`);

const keptHolds = (callId: string, line: string) =>
  until(() => kept(callId).includes(line), `"${line}" kept`);

/** The captain says `text` in the provider's turn `item`, and it is written out. */
async function captain(callId: string, item: string, text: string) {
  standIn.takesTurn(item);
  standIn.hears(text, item);
  await keptHolds(callId, `captain: ${text}`);
}

/** The voice says `text` and finishes playing it, so its next words are a new reply. */
async function voice(callId: string, text: string) {
  standIn.say(text);
  await keptHolds(callId, `voice: ${text}`);
  await until(
    () =>
      heard.some(
        (live) =>
          live.kind === "turn" &&
          live.turn.voice?.ended === "done" &&
          live.turn.voice.text.includes(text),
      ),
    `"${text}" played out`,
  );
}

describe("a call's kept words", () => {
  it.each([
    ["a Mac", false],
    ["an iPhone", true],
  ])("are every word of both sides, in order, from %s", async (_from, phone) => {
    const callId = await startCall(phone);
    await captain(callId, "i1", "Hi, can you hear me?");
    await voice(callId, "I can. What do you need?");
    await captain(callId, "i2", "What day is it?");
    await voice(callId, "It's Sunday.");
    await captain(callId, "i3", "Is the phone fix out yet?");
    standIn.askForWork("Is the phone fix out?");
    await until(() => asked[0], "the request");
    broadcast({ type: "user_turn", text: "Is the phone fix out?", spoken: true, askId: "ask-1" });
    broadcast({ type: "firstmate_reply", text: "Yes, it went out at five.", askId: "ask-1" });
    await keptHolds(callId, "voice: Yes, it went out at five.");
    await until(
      () =>
        heard.some(
          (live) =>
            live.kind === "turn" &&
            live.turn.voice?.ended === "done" &&
            live.turn.voice.text === "Yes, it went out at five.",
        ),
      "the reply played out",
    );
    standIn.say("There is also one card", 5);
    await keptHolds(callId, "voice: There is also one card");
    standIn.talkOver();
    await keptHolds(callId, "voice: There is also one card [cut]");
    await captain(callId, "i4", "Later, thanks.");
    calls.end(callId);

    expect(kept(callId)).toEqual([
      "captain: Hi, can you hear me?",
      "voice: I can. What do you need?",
      "captain: What day is it?",
      "voice: It's Sunday.",
      "captain: Is the phone fix out yet?",
      "voice: Yes, it went out at five.",
      "voice: There is also one card [cut]",
      "captain: Later, thanks.",
    ]);
    // The key the request's message keeps (`captain_asks.call_turn`).
    expect(
      db
        .prepare("SELECT call_turn FROM call_words WHERE words = ?")
        .pluck()
        .get("Is the phone fix out yet?"),
    ).toBe(asked[0]?.callTurn);
    const times = words.words(callId).map((piece) => piece.atMs);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(words.list(0)).toEqual([expect.objectContaining({ callId, pieces: 8 })]);
  });

  // The task's words: "an app quit mid-call loses only the piece being spoken".
  it("hold everything settled while the call still goes, and not the words still being spoken", async () => {
    const callId = await startCall();
    await captain(callId, "i1", "Morning.");
    await voice(callId, "Morning, captain.");
    standIn.writes("Move the sign-in", "i2");
    await until(
      () =>
        heard.some(
          (live) =>
            live.kind === "turn" &&
            live.turn.words.some((word) => word.text === "Move the sign-in"),
        ),
      "the words being spoken",
    );

    // What a new start of the app reads from the file.
    expect(new CallWords(db, () => {}).words(callId).map((piece) => piece.text)).toEqual([
      "Morning.",
      "Morning, captain.",
    ]);

    // A hang-up settles the words as last shown.
    calls.end(callId);
    expect(kept(callId).at(-1)).toBe("captain: Move the sign-in");
  });

  it("leave nothing behind once deleted, even from a call still going", async () => {
    const callId = await startCall();
    await captain(callId, "i1", "Forget this one.");
    words.delete(callId);
    standIn.say("I will.");
    await until(
      () => heard.some((live) => live.kind === "words" && live.text === "I will."),
      "the voice's words",
    );
    calls.end(callId);
    expect(db.prepare("SELECT COUNT(*) FROM call_words").pluck().get()).toBe(0);
  });

  it("all go when the task data is purged", async () => {
    const first = await startCall();
    await captain(first, "i1", "An earlier call.");
    calls.end(first);
    const second = await startCall();
    await captain(second, "i2", "The call going on.");

    words.purge();
    calls.end(second);

    expect(words.list(0)).toEqual([]);
  });
});

// The task's words: "shows every word from both sides in order". GPT-Live and
// Gemini name no turn for the person's words, so the turn joins them.
describe("words with no item of their own", () => {
  it("stay after the reply they followed, and late ones of one sentence stay whole", () => {
    const db = openInMemoryDatabase();
    const words = new CallWords(db, () => {});
    const turns = new CallTurns("call.");
    const recorder = words.record("call", 0);
    const events: CallTurnEvent[] = [
      { at: 0, kind: "speech", on: true },
      { at: 100, kind: "heard", text: "Is the fix out" },
      { at: 200, kind: "speech", on: false },
      { at: 300, kind: "request", id: "r1", text: "Is the fix out?" },
      { at: 400, kind: "speech", on: true },
      { at: 500, kind: "heard", text: "And the weather" },
      { at: 600, kind: "speech", on: false },
      { at: 700, kind: "reply-start", reply: "v1" },
      { at: 750, kind: "said", text: "On it." },
      // The provider's transcript trailing the reply's first audio.
      { at: 800, kind: "heard", text: " today?" },
      { at: 900, kind: "reply-end", reply: "v1" },
      { at: 2_000, kind: "speech", on: true },
      { at: 2_100, kind: "heard", text: " Never mind that." },
    ];
    for (const event of events)
      recorder.take(
        event,
        turns,
        turns.step(event).map((turn) => turn.key),
      );

    expect(words.words("call").map((piece) => `${piece.who}: ${piece.text}`)).toEqual([
      "captain: Is the fix out",
      "captain: And the weather today?",
      "voice: On it.",
      "captain: Never mind that.",
    ]);
  });
});
