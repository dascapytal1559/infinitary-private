import { expect, test } from "@playwright/test";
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
import { regionShot } from "./pictures";
import { readSavedData } from "./savedData";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * From the captain's ask, "What was the thing you said earlier about
 * warehousing the calls in Infinitary? Can we do that?": Conversation lists
 * each call's words from both sides, a call of small talk included, and
 * Delete, which asks once, leaves none behind (docs/live-voice.md, "Kept
 * words"). The voice is a stand-in for xAI's realtime address.
 */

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
const LONG =
  "All calm here. Three tasks are running, two are done since breakfast, and nothing waits on you but the release card.";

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
    env: { INFINITARY_LIVE_VOICE_GROK_URL: url },
  });
  const { app, page } = launched;
  await voiceSettled(page);
  const row = page.locator("[data-prompt-dock] [data-call-row]");
  const call = page.getByRole("button", { name: m.uiCallStart() });
  await focusOn(call);
  await pressKey(call, "Enter");
  await expect(row).toHaveAttribute("data-call-row", "live");

  voice.hears(HELLO);
  await expect(bubbleWords(yourBubble(page))).toHaveText(HELLO);
  voice.say(WELL);
  await expect(bubbleWords(mateBubble(page))).toHaveText(WELL);
  voice.hears(ASKED);
  await expect(bubbleWords(yourBubble(page))).toHaveText(ASKED);
  voice.say(ANSWERED);
  await expect(bubbleWords(mateBubble(page))).toHaveText(ANSWERED);
  voice.say(LONG, 8);
  await expect(bubbleWords(mateBubble(page))).toContainText("All calm here.");
  voice.talkOver();

  const end = row.locator("[data-call-end]");
  await focusOn(end);
  await pressKey(end, "Enter");
  await expect(row).toHaveCount(0);

  await runFromSearch(app, page, "firstmate.reply");
  await expect(conversation(page)).toBeVisible();
  await regionShot(conversation(page), test.info().outputPath("conversation.png"));
  const head = conversation(page).locator("[data-call-head]");
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await focusOn(head);
  await pressKey(head, "Enter");
  const lines = conversation(page).locator("[data-call] li");
  await expect(lines).toHaveCount(5);
  await expect(lines).toContainText([HELLO, WELL, ASKED, ANSWERED, "All calm here."]);
  await expect(lines.last()).toContainText(m.shellConversationCallCutOff());
  await regionShot(conversation(page), test.info().outputPath("conversation-call-open.png"));

  const remove = conversation(page).getByRole("button", {
    name: m.shellConversationCallDelete(),
    exact: true,
  });
  await focusOn(remove);
  await pressKey(remove, "Enter");
  const keep = conversation(page).getByRole("button", { name: m.shellConversationCallKeep() });
  await expect(keep).toBeFocused();
  await regionShot(conversation(page), test.info().outputPath("conversation-call-delete.png"));
  await pressKey(keep, "Escape");
  await expect(keep).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(await keptRows(userDataDir)).toBe(5);

  await pressKey(remove, "Enter");
  await expect(keep).toBeFocused();
  await focusOn(remove);
  await pressKey(remove, "Enter");
  await expect(head).toHaveCount(0);
  expect(await keptRows(userDataDir)).toBe(0);
});
