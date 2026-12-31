import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VoiceStandIn } from "@core/call/voiceStandIn";
import { contractChange } from "@core/connection/contractChanges";
import { LIVE_VOICE_SOURCES_CHANGE } from "@core/connection/liveVoiceSourcesCompatibility";
import { LIVE_VOICE_CALLS } from "@core/connection/secretConsumersCompatibility";
import type { Core } from "@core/index";
import { CHOICE_ATTACHMENTS } from "@shared/choiceCarried";
import {
  DEFAULT_LIVE_VOICE,
  GROK_VOICE_MODEL,
  LIVE_VOICE_APPROVAL_VERSION,
} from "@shared/liveVoice";
import type { MockProviderServer } from "../e2e/mockProvider";
import { callFinished, callNamed } from "../e2e/scenarios/callFinished";
import { cardHandle, resultOf, seedGrokVoicePicked } from "./liveVoiceHome";
import { MARKER_ROWS, PLAN_CARD } from "./planCard";

/** How the first mate answers the requests the journey says on a call: each waits until the journey lets it go. */
export const callAsks = ({ call }: { call?: boolean }) => (call ? [callFinished, callNamed] : []);

/** The changes a computer from before calls leaves out of its welcome, with the choice attachments that came before them. */
export const BEFORE_CALLS = [
  contractChange(CHOICE_ATTACHMENTS),
  LIVE_VOICE_CALLS,
  contractChange("calls-offered"),
  LIVE_VOICE_SOURCES_CHANGE,
];

/** Only the welcome differs, so a capable voice cannot mask a missing channel. */
export const BEFORE_CALL_HOLD = [contractChange("fork-call-hold")];

/**
 * The computer's side of the call part (scripts/phone-test-plan.ts; docs/live-voice.md, "From a phone"): the voice a
 * call from the phone opens, standing in for xAI's realtime address, and what the journey has it hear and say. Every
 * answer is fixed, so it shows what the phone and its computer send and draw, never what a real voice says.
 */
export async function startPhoneCall(userData: string, firstMate: MockProviderServer) {
  seedGrokVoicePicked(userData);
  const voice = new VoiceStandIn();
  process.env.INFINITARY_LIVE_VOICE_GROK_URL = await voice.start();
  // The home's speech detector takes the phone's steady tone for no speech, so a call would close its voice 30 s after
  // the last words and hear no more of the tone. An hour, as the desktop's launcher sets, ends in no step of the part.
  process.env.INFINITARY_LIVE_VOICE_QUIET_MS = "3600000";
  let controls: ReturnType<typeof phoneCallControls> | undefined;
  return {
    command: (core: Core, command: string, body: () => Promise<string>) => {
      controls ??= phoneCallControls(core, voice, firstMate, join(userData, "call-speech"));
      return controls(command, body);
    },
    stop: () => {
      delete process.env.INFINITARY_LIVE_VOICE_GROK_URL;
      delete process.env.INFINITARY_LIVE_VOICE_QUIET_MS;
      return voice.stop();
    },
  };
}

/** A piece of 16-bit speech as loud as the phone's test tone, against the silence a muted phone sends. */
const loud = (pcm: Buffer) => {
  for (let at = 0; at + 1 < pcm.length; at += 2)
    if (Math.abs(pcm.readInt16LE(at)) > 1_000) return true;
  return false;
};

/** The version the voice was last told for a card in front, as it names it back; it keeps it once none is. */
const versionTold = (voice: VoiceStandIn) =>
  voice.received
    .map((sent) => /Version: (\S+)\. /.exec(String((sent.session as Said)?.instructions))?.[1])
    .findLast(Boolean) ?? "";
type Said =
  | { instructions?: string; turn_detection?: { silence_duration_ms?: number } }
  | undefined;

/**
 * What the newest session holds of the person's turn, in ms: how much of it is speech, the longest quiet after the first
 * of it, and the quiet at which xAI takes the turn, 500 unless the session asked for another (docs/live-voice/hold-a-message.md).
 */
function turnAt(voice: VoiceStandIn) {
  const setup = voice.setups.at(-1);
  const heard = Buffer.concat(
    voice.received
      .slice(voice.received.findLastIndex((sent) => sent.session === setup) + 1)
      .filter((sent) => sent.type === "input_audio_buffer.append")
      .map((sent) => Buffer.from(String(sent.audio), "base64")),
  );
  const [step, bytes] = [20, 640];
  let [spoken, quiet, run] = [0, 0, 0];
  for (let at = 0; at + bytes <= heard.length; at += bytes)
    if (loud(heard.subarray(at, at + bytes))) {
      spoken += step;
      run = 0;
    } else if (spoken > 0) {
      run += step;
      quiet = Math.max(quiet, run);
    }
  return { spoken, quiet, wait: (setup as Said)?.turn_detection?.silence_duration_ms ?? 500 };
}

/** Two stretches of a person reading, 0.6 s and 0.9 s (tests/fixtures/sound/README.md), as heldTurn.test.ts cuts them. */
const STRETCHES = [
  [0, 0.6],
  [2, 2.9],
] as const;
function stretch(said: number) {
  const [from, to] = STRETCHES[said - 1] ?? [0, 0];
  const wav = readFileSync(join(import.meta.dirname, "../fixtures/sound/speech-16k.wav"));
  const pcm = wav.indexOf("data", 12, "latin1") + 8;
  return wav.subarray(pcm + from * 32_000, pcm + to * 32_000);
}

function phoneCallControls(
  core: Core,
  voice: VoiceStandIn,
  firstMate: MockProviderServer,
  speech: string,
) {
  // A first mate's computer from before turns sends a call's words alone, whatever the phone lists.
  const { calls } = core.services;
  const start = calls.start.bind(calls);
  let sendsTurns = true;
  // The turns the phone was sent that still take words: what is said next joins one (src/core/call/callTurns.ts).
  const open = new Set<string>();
  calls.start = (input, listener) =>
    start(input, {
      ...listener,
      ...(sendsTurns ? {} : { turns: false }),
      hear: (live) => {
        if (live.kind === "turn") {
          if (live.turn.closed) open.delete(live.turn.key);
          else open.add(live.turn.key);
        }
        listener.hear(live);
      },
    });
  // The voice's newest move, so a later request can read its result.
  let newest = "";
  let said = 0;
  const addCard = (id: string, title: string, body: string) => {
    core.services.supervisor.addFirstmateCard({
      id,
      title,
      body,
      actions: [{ id: "ok", label: "Use it", default: true }],
    });
    return { title };
  };
  const pick = (picked: boolean) => {
    core.services.settings.setLiveVoice({
      ...DEFAULT_LIVE_VOICE,
      pick: picked ? { source: "xai", model: GROK_VOICE_MODEL } : null,
      approvals: { xai: LIVE_VOICE_APPROVAL_VERSION },
    });
    return { picked };
  };
  const state = () => {
    const pieces = voice.received
      .filter((sent) => sent.type === "input_audio_buffer.append")
      .map((sent) => Buffer.from(String(sent.audio), "base64"));
    return {
      opened: voice.urls.length,
      closed: voice.closes,
      instructions: voice.instructions() ?? "",
      pieces: pieces.length,
      loud: pieces.filter(loud).length,
      turn: turnAt(voice),
      pressed: resultOf(voice, newest) ?? "",
      turnOpen: open.size > 0,
    };
  };
  /** Answers one of this part's commands; undefined for any other. */
  return async (command: string, body: () => Promise<string>): Promise<unknown> => {
    switch (command) {
      case "GET call-state":
        return state();
      case "POST call-voice-picked":
        return pick(true);
      case "POST call-voice-unpicked":
        return pick(false);
      // The captain's words, as a provider writes them out: the turn it took them as, then their words, which
      // may change until it is done with them.
      case "POST call-takes":
        voice.takesTurn(await body());
        return state();
      case "POST call-writes": {
        const { words, item } = JSON.parse(await body()) as { words: string; item: string };
        voice.writes(words, item);
        return state();
      }
      case "POST call-heard": {
        const { words, item } = JSON.parse(await body()) as { words: string; item: string };
        voice.hears(words, item);
        return state();
      }
      case "POST call-say": {
        const { words, seconds } = JSON.parse(await body()) as { words: string; seconds?: number };
        voice.say(words, seconds);
        return state();
      }
      case "POST call-talk-over":
        voice.talkOver();
        return state();
      case "POST call-ask":
        voice.askForWork(await body());
        return state();
      // Asked aloud for it, the voice picks the card with this title from the cards list and goes to it by its handle, as a real voice does.
      case "POST call-go-to": {
        const title = await body();
        const handle = cardHandle(voice, title);
        if (!handle) throw new Error(`The cards list names no card titled "${title}"`);
        voice.hears(`Show me ${title}`);
        newest = voice.press("cards.go-to", handle);
        return state();
      }
      // A long card whose storage format sits in a fold inside a fold (docs/live-voice/sections.md).
      case "POST call-plan-card": {
        const { id, title, body: plan, actions } = PLAN_CARD;
        core.services.supervisor.addFirstmateCard({ id, title, body: plan, actions });
        return { title };
      }
      // The voice shows the section with this name in the card in front, by its handle, and names words to light in it.
      case "POST call-show-section": {
        const name = await body();
        const section = new RegExp(`(s\\d+) [a-z ]+ "${name}"`).exec(
          voice.instructions() ?? "",
        )?.[1];
        if (!section) throw new Error(`The card note names no section "${name}"`);
        newest = voice.press("cards.show-section", undefined, {
          section,
          words: MARKER_ROWS,
        });
        return state();
      }
      // The voice puts the card in front aside, or hears why it cannot.
      case "POST call-minimize":
        newest = voice.press("cards.minimize");
        return state();
      // The voice turns the card in front to its thread, or hears why it cannot.
      case "POST call-thread":
        newest = voice.press("cards.thread");
        return state();
      // The whole of a request whose first part went at a pause.
      case "POST call-finish":
        voice.askForWork(await body(), true);
        return state();
      case "POST call-press":
        newest = voice.press("card.press", undefined, {
          button: await body(),
          version: versionTold(voice),
        });
        return state();
      case "GET call-held":
        return { held: firstMate.heldThreadAnswers() };
      case "POST call-answer":
        firstMate.releaseThreadAnswer();
        return state();
      case "POST call-without-turns":
        sendsTurns = false;
        return state();
      case "POST call-with-turns":
        sendsTurns = true;
        return state();
      case "POST call-hang-up":
        voice.hangUp();
        return state();
      // A second card beside the join's own, so the captain can look at another one during a call.
      case "POST call-card":
        return addCard(
          "phone-call-card",
          "Name the harbour",
          "<p>Two names fit the new harbour.</p>",
        );
      // One more, whose button nobody has pressed yet.
      case "POST call-berth-card":
        return addCard("phone-call-berth", "Name the berth", "<p>One name fits the new berth.</p>");
      // Where the phone's stand-in microphone finds what the person says (PhoneCallSound.swift): nothing, until they speak.
      case "POST call-speech":
        mkdirSync(speech, { recursive: true });
        return { folder: speech };
      case "POST call-speaks": {
        said += 1;
        const file = join(speech, `say-${said}.pcm`);
        // The phone takes the file as soon as its name is there, so it gets that name whole.
        writeFileSync(`${file}.part`, stretch(said));
        renameSync(`${file}.part`, file);
        return state();
      }
    }
  };
}
