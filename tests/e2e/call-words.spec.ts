import { expect, type Page, test } from "@playwright/test";
import { VoiceStandIn } from "../../src/core/call/voiceStandIn";
import { openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import * as m from "../../src/shared/i18n/messages.generated";
import { GROK_VOICE_MODEL, LIVE_VOICE_APPROVAL_VERSION } from "../../src/shared/liveVoice";
import { seedGrokSubscription } from "../helpers/liveVoiceHome";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry } from "./accountFixtures";
import { voiceSettled } from "./dictation";
import { bubbleWords, conversation, mateBubble, yourBubble } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { readSavedData } from "./savedData";
import { CALL_ANSWER_REPLY, CALL_REQUEST, callAnswer } from "./scenarios/callAnswer";
import { commandSearch, focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * From the captain's ask, "What was the thing you said earlier about
 * warehousing the calls in Infinitary? Can we do that?": Conversation lists
 * each call's words from both sides, a call of small talk included, and
 * Delete, which asks once, leaves none behind (docs/live-voice.md, "Kept
 * words"). The voice is a stand-in for xAI's realtime address.
 */

declare global {
  interface Window {
    /** The words of each reply of the voice that played out on this call. */
    __playedOut?: string[];
  }
}

let launched: LaunchedApp | undefined;
let standIn: VoiceStandIn | undefined;

test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
  await standIn?.stop();
  standIn = undefined;
});

const HELLO = "Morning. How are you today?";
const WELL = "Very well, thank you for asking.";
const ASKED = "What is left for today?";
const ANSWERED = "Two cards wait for you.";
const OPENING = "All calm here.";
const LONG = `${OPENING} Three tasks are running, two are done since breakfast, and nothing waits on you but the release card.`;

const SPOKEN = `${CALL_REQUEST}, please.`;

/** Waits for the voice's reply to finish playing, past which speech no longer cuts it. */
const playedOut = (page: Page, words: string) =>
  expect
    .poll(() => page.evaluate(() => window.__playedOut ?? []))
    .toContainEqual(expect.stringContaining(words));

const keptRows = (userDataDir: string) =>
  readSavedData(
    userDataDir,
    (db) =>
      (db.prepare("SELECT COUNT(*) AS count FROM call_words").get() as { count: number }).count,
  );

test("a call's words from both sides are listed in Conversation, and Delete leaves none", async () => {
  test.setTimeout(180_000);
  standIn = new VoiceStandIn();
  const voice = standIn;
  const url = await voice.start();
  const userDataDir = scratchDir("infinitary-call-kept-");
  seedAccountRegistry(userDataDir, [seedGrokSubscription(userDataDir)]);
  const db = openDatabase(userDataDir);
  try {
    new SettingsStore(db).setLiveVoice({
      version: 1,
      pick: { source: "xai", model: GROK_VOICE_MODEL },
      approvals: { xai: LIVE_VOICE_APPROVAL_VERSION },
    });
  } finally {
    db.close();
  }
  launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    scenarios: [callAnswer],
    env: { INFINITARY_LIVE_VOICE_GROK_URL: url },
  });
  const { app, page, mockProvider } = launched;
  // The voice's subscription would otherwise take the first mate off the stand-in model.
  await page.evaluate(() =>
    window.infinitary.settings.setFirstmateModel({ provider: "fm-mock", id: "mock-1" }),
  );
  await voiceSettled(page);
  const row = page.locator("[data-prompt-dock] [data-call-row]");
  const call = page.getByRole("button", { name: m.uiCallStart() });
  await page.evaluate(() => {
    const done: string[] = [];
    window.__playedOut = done;
    window.infinitary.voice.onCall((live) => {
      if (live.kind === "turn" && live.turn.voice?.ended === "done")
        done.push(live.turn.voice.text);
    });
  });
  await focusOn(call);
  await pressKey(call, "Enter");
  await expect(row).toHaveAttribute("data-call-row", "live");

  // Each turn of the captain's is named, as Grok Voice names them.
  voice.hears(HELLO, "turn-1");
  await expect(bubbleWords(yourBubble(page))).toContainText(HELLO);
  voice.say(WELL);
  await playedOut(page, WELL);
  voice.hears(ASKED, "turn-2");
  await expect(bubbleWords(yourBubble(page))).toContainText(ASKED);
  voice.say(ANSWERED);
  await playedOut(page, ANSWERED);
  voice.say(LONG, 8);
  await expect(bubbleWords(mateBubble(page))).toContainText(OPENING);
  voice.talkOver();
  voice.hears(SPOKEN, "turn-3");
  voice.askForWork(CALL_REQUEST);
  await expect.poll(() => mockProvider?.heldThreadAnswers(), { timeout: 45_000 }).toBe(1);
  mockProvider?.releaseThreadAnswer();
  await playedOut(page, CALL_ANSWER_REPLY);

  const end = row.locator("[data-call-end]");
  await focusOn(end);
  await pressKey(end, "Enter");
  await expect(row).toHaveCount(0);

  await runFromSearch(app, page, "firstmate.reply");
  await expect(conversation(page)).toBeVisible();
  await expect(commandSearch(page).dialog).toHaveCount(0);
  await page.screenshot({
    animations: "disabled",
    path: test.info().outputPath("conversation.png"),
  });
  const head = conversation(page).locator("[data-call-head]");
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await focusOn(head);
  await pressKey(head, "Enter");
  const lines = conversation(page).locator("[data-call] li");
  await expect(lines).toHaveCount(7);
  await expect(lines).toContainText([
    HELLO,
    WELL,
    ASKED,
    ANSWERED,
    OPENING,
    SPOKEN,
    CALL_ANSWER_REPLY,
  ]);
  await expect(lines.nth(4)).toContainText(m.shellConversationCallCutOff());
  // The request's message and the words it was asked in hold one key.
  const keys = await readSavedData(userDataDir, (saved) => [
    saved.prepare("SELECT call_turn FROM call_words WHERE words = ?").pluck().get(SPOKEN),
    saved.prepare("SELECT call_turn FROM captain_asks WHERE call_turn IS NOT NULL").pluck().get(),
  ]);
  expect(keys[0]).toBe(keys[1]);
  await page.screenshot({
    animations: "disabled",
    path: test.info().outputPath("conversation-call-open.png"),
  });

  const remove = conversation(page).getByRole("button", {
    name: m.shellConversationCallDelete(),
    exact: true,
  });
  await focusOn(remove);
  await pressKey(remove, "Enter");
  const keep = conversation(page).getByRole("button", { name: m.shellConversationCallKeep() });
  await expect(keep).toBeFocused();
  await page.screenshot({
    animations: "disabled",
    path: test.info().outputPath("conversation-call-delete.png"),
  });
  await pressKey(keep, "Escape");
  await expect(keep).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(await keptRows(userDataDir)).toBe(7);

  await pressKey(remove, "Enter");
  await expect(keep).toBeFocused();
  await focusOn(remove);
  await pressKey(remove, "Enter");
  await expect(head).toHaveCount(0);
  expect(await keptRows(userDataDir)).toBe(0);
});
