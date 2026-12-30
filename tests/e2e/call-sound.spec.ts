import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { VoiceStandIn } from "../../src/core/call/voiceStandIn";
import { cardFileSavedWords } from "../../src/renderer/src/cards/cardFileWords";
import * as m from "../../src/shared/i18n/messages.generated";
import { seedGrokVoicePicked } from "../helpers/liveVoiceHome";
import { scratchDir } from "../helpers/scratchDirs";
import { voiceSettled } from "./dictation";
import { conversation } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { startMockProvider } from "./mockProvider";
import { readSavedData } from "./savedData";
import { focusOn, pressKey, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * From the captain's answer to INF-1126's plan, "Words and both voices:
 * replay the whole call": a call's sound is kept beside its words once the
 * switch is on, plays from its line in Conversation on the first mate's
 * computer and in another computer's window, and goes with Delete
 * (docs/live-voice/kept-sound.md). The voice is a stand-in for xAI's
 * realtime address and the microphone Chromium's own beep, every half second.
 */

const GREETED = "Very well, thank you for asking.";
const ASKED = "What is left for today?";
const LONG =
  "Three tasks are running, two are done, and nothing waits on you but the release card.";

let standIn: VoiceStandIn;
let url: string;
const open: LaunchedApp[] = [];

test.beforeEach(async () => {
  standIn = new VoiceStandIn();
  url = await standIn.start();
});
test.afterEach(async () => {
  for (const app of open.splice(0)) await app.close();
  await standIn.stop();
});

const callRow = (page: Page) => page.locator("[data-prompt-dock] [data-call-row]");
const viewer = (page: Page) => page.locator("[data-file-viewer]");
const player = (page: Page) => viewer(page).locator("[data-file-viewer-player]");

async function press(control: Locator, key = "Enter"): Promise<void> {
  await focusOn(control);
  await pressKey(control, key);
}

async function startCall(page: Page): Promise<void> {
  await voiceSettled(page);
  await press(page.getByRole("button", { name: m.uiCallStart() }));
  await expect(callRow(page)).toHaveAttribute("data-call-row", "live");
}
async function endCall(page: Page): Promise<void> {
  await press(callRow(page).locator("[data-call-end]"));
  await expect(callRow(page)).toHaveCount(0);
}

/** Resolves once the voice is sent a piece of the captain's that sounds, as a provider's speech detector does. */
async function voiceHearsSpeech(): Promise<void> {
  const from = standIn.received.length;
  await expect
    .poll(
      () =>
        standIn.received
          .slice(from)
          .some(
            (message) =>
              message.type === "input_audio_buffer.append" &&
              Buffer.from(String(message.audio), "base64").some((byte) => byte !== 0),
          ),
      { intervals: [20] },
    )
    .toBe(true);
}

/** Puts keeping sound on, as the captain does in Settings. */
async function keepSound({ app, page }: LaunchedApp): Promise<void> {
  await pressWindowKey(app, ",", ["meta"]);
  await press(page.locator('[role="tab"][id$="-tab-subscriptions"]'));
  const keep = page.locator('[data-setting="live-voice-sound"]').getByRole("switch");
  await expect(keep).toHaveAttribute("aria-checked", "false");
  await press(keep, "Space");
  await expect(keep).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(keep).toHaveCount(0);
}

/** Opens Conversation and the newest call's line in it. */
async function openLine({ app, page }: LaunchedApp): Promise<Locator> {
  await runFromSearch(app, page, "firstmate.reply");
  const line = conversation(page).locator("[data-call]").last();
  await press(line.locator("[data-call-head]"));
  return line;
}
const playOf = (line: Locator) =>
  line.getByRole("button", { name: m.uiPictureViewerPlay(), exact: true });

/** Plays the sound the viewer opened on, from the keyboard, until it moves on. */
async function plays(page: Page): Promise<void> {
  await expect(player(page)).toHaveAttribute("data-file-viewer-player", "paused");
  await page.keyboard.press(" ");
  await expect(player(page)).toHaveAttribute("data-file-viewer-player", "playing");
  await expect(viewer(page).locator("[data-file-viewer-time]")).toHaveText(/^0:0[1-9] \//);
}

type Line = { words: string; at: number; cut: number };
/** The newest call as the home saved it, and its file. */
function kept({ userDataDir }: LaunchedApp) {
  const { id, startedAt, lines } = readSavedData(userDataDir, (db) => {
    const call = db
      .prepare(
        "SELECT call_id AS id, started_at AS startedAt FROM call_words ORDER BY started_at DESC",
      )
      .get() as { id: string; startedAt: number };
    const lines = db
      .prepare("SELECT words, at_ms AS at, cut FROM call_words WHERE call_id = ?")
      .all(call.id) as Line[];
    return { ...call, lines };
  });
  const lineOf = (words: string) => lines.find((line) => line.words.startsWith(words)) as Line;
  return { id, startedAt, lineOf, path: join(userDataDir, "calls", `${id}.wav`) };
}

/** When a side of a file sounds, in ms from the call's start, over quiet longer than `quiet` ms. */
function sounding(file: Buffer, side: "captain" | "voice", quiet: number): [number, number][] {
  const found: [number, number][] = [];
  for (let at = side === "captain" ? 44 : 46; at < file.length; at += 4) {
    if (file.readInt16LE(at) === 0) continue;
    const ms = Math.floor((at - 44) / 64);
    const last = found.at(-1);
    if (last && ms - last[1] <= quiet) last[1] = ms;
    else found.push([ms, ms]);
  }
  return found;
}

test("a call's sound is kept only with the switch on, each side at its written time, and goes with Delete", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-call-sound-");
  seedGrokVoicePicked(userDataDir);
  const launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: { INFINITARY_LIVE_VOICE_GROK_URL: url },
  });
  open.push(launched);
  const { page } = launched;

  await test.step("a call on a new home leaves its words and no file", async () => {
    await startCall(page);
    standIn.say(GREETED);
    await voiceHearsSpeech();
    await endCall(page);
    expect(kept(launched).lineOf(GREETED)).toBeDefined();
    expect(existsSync(join(userDataDir, "calls"))).toBe(false);
  });

  await keepSound(launched);
  const muted = { from: 0, to: 0 };
  await test.step("the captain speaks, mutes, speaks again and talks over the voice", async () => {
    await startCall(page);
    await voiceHearsSpeech();
    await press(callRow(page).locator("[data-call-mute]"));
    muted.from = Date.now();
    standIn.say(GREETED);
    // Long enough that the beep, every half second, would show in it.
    await page.waitForTimeout(3_000);
    muted.to = Date.now();
    await press(callRow(page).locator("[data-call-mute]"));
    await voiceHearsSpeech();
    standIn.talkOver();
    standIn.takesTurn("turn-1");
    standIn.hears(ASKED, "turn-1");
    standIn.say(LONG, 8);
    await page.waitForTimeout(2_000);
    standIn.talkOver();
    standIn.hears("Thank you, that is all.", "turn-2");
    await page.waitForTimeout(1_500);
    await endCall(page);
  });

  const call = kept(launched);
  const file = readFileSync(call.path);
  await test.step("the file holds both sides on the call's clock", () => {
    // Two sides of 16 kHz, 16 bits, and as much sound as the header says.
    expect([file.readUInt16LE(22), file.readUInt32LE(24), file.readUInt16LE(34)]).toEqual([
      2, 16_000, 16,
    ]);
    expect(file.readUInt32LE(40)).toBe(file.length - 44);

    const captain = sounding(file, "captain", 1_000);
    expect(captain).toHaveLength(2);
    const [before, after] = captain as [[number, number], [number, number]];
    expect(before[1]).toBeLessThan(muted.from - call.startedAt + 300);
    expect(after[0]).toBeGreaterThan(muted.to - call.startedAt - 300);
    expect(Math.abs(after[0] - call.lineOf(ASKED).at)).toBeLessThan(333);

    const voice = sounding(file, "voice", 200);
    expect(voice).toHaveLength(2);
    const [greeted, long] = voice as [[number, number], [number, number]];
    expect(Math.abs(greeted[0] - call.lineOf(GREETED).at)).toBeLessThan(333);
    expect(Math.abs(long[0] - call.lineOf(LONG.slice(0, 20)).at)).toBeLessThan(333);
    // Eight seconds were sent at once, and the captain cut them two seconds in.
    expect(call.lineOf(LONG.slice(0, 20)).cut).toBe(1);
    expect(long[1] - long[0]).toBeLessThan(3_000);
  });

  const line = await openLine(launched);
  await test.step("Play opens it in the file viewer from the keyboard, and Esc gives focus back", async () => {
    await press(playOf(line));
    await plays(page);
    await page.keyboard.press("Escape");
    await expect(viewer(page)).toHaveCount(0);
    await expect(playOf(line)).toBeFocused();
  });

  await test.step("Delete names the sound and removes it with the words", async () => {
    const remove = line.getByRole("button", { name: m.shellConversationCallDelete(), exact: true });
    await press(remove);
    await expect(line).toContainText(m.shellConversationCallDeleteAskSound());
    await press(remove);
    await expect(conversation(page).locator("[data-call]")).toHaveCount(1);
    expect(readdirSync(join(userDataDir, "calls"))).toEqual([]);
    expect(kept(launched).id).not.toBe(call.id);
  });
});

test("a call the app was stopped under still plays, at home and in another computer's window", async () => {
  test.setTimeout(240_000);
  const homeDir = scratchDir("infinitary-call-sound-home-");
  seedGrokVoicePicked(homeDir);
  const provider = await startMockProvider();
  const launchHome = () =>
    launchApp({
      userDataDir: homeDir,
      reuseMockProvider: provider,
      env: { INFINITARY_DEVICE_NAME: "MacBook Pro", INFINITARY_LIVE_VOICE_GROK_URL: url },
    });
  try {
    const first = await launchHome();
    open.push(first);
    await keepSound(first);
    await startCall(first.page);
    await voiceHearsSpeech();
    standIn.say(LONG, 4);
    await first.page.waitForTimeout(5_000);
    await test.step("the app stops with the call going on", async () => {
      const child = first.app.process();
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGKILL");
      await exited;
      open.splice(open.indexOf(first), 1);
    });
    const { path } = kept(first);
    // The stop can fall between two writes, so a tenth of a second and half a
    // sample more stand for sound written before its header was.
    appendFileSync(path, Buffer.alloc(6_402, 1));

    const home = await launchHome();
    open.push(home);
    await expect
      .poll(() => {
        const file = readFileSync(path);
        return file.readUInt32LE(40) === file.length - 44 && file.length > 44 + 3 * 64_000;
      })
      .toBe(true);
    const line = await openLine(home);
    await expect(line).toContainText(LONG.slice(0, 20));
    await expect(line).toContainText(m.shellConversationCallSoundIncomplete());
    await press(playOf(line));
    await plays(home.page);
    await home.page.keyboard.press("Escape");
    await expect(viewer(home.page)).toHaveCount(0);

    const other = await launchApp({ env: { INFINITARY_DEVICE_NAME: "MacBook Air" } });
    open.push(other);
    const window = other.page;
    const invite = await home.page.evaluate(() =>
      globalThis.window.infinitary.devices.invite({ kind: "mac" }),
    );
    await window.evaluate((link) => {
      void globalThis.window.infinitary.devices.join(link);
    }, invite.link);
    await expect(window.locator("[data-remote-control]")).toHaveAttribute(
      "data-remote-control",
      "in-reach",
    );
    await press(playOf(await openLine(other)));
    await plays(window);
    const downloads = await other.app.evaluate(({ app }) => app.getPath("downloads"));
    await press(viewer(window).locator("[data-file-viewer-save]"));
    await expect(viewer(window).locator("[data-file-viewer-saved]")).toHaveText(/\.wav/);
    const [saved] = readdirSync(downloads).filter((name) => name.endsWith(".wav"));
    await expect(viewer(window).locator("[data-file-viewer-saved]")).toHaveText(
      cardFileSavedWords(saved as string),
    );
    expect(readFileSync(join(downloads, saved as string)).equals(readFileSync(path))).toBe(true);
    expect(existsSync(join(other.userDataDir, "calls"))).toBe(false);
  } finally {
    await provider.close();
  }
});
