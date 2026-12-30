import type { KeptCall } from "@shared/callWords";
import { formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { LiveVoiceView } from "@shared/liveVoice";
import { LOST_ANSWER } from "@shared/lostAnswer";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CallLine } from "../../src/renderer/src/app/conversationCalls";
import { useShellStore } from "../../src/renderer/src/app/store";
import { CARD_FILE_WORDS } from "../../src/renderer/src/cards/cardFileWords";
import { LiveVoiceGroup } from "../../src/renderer/src/settings/LiveVoiceGroup";
import { type FakeBridge, fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome } from "./freshHome";

/**
 * INF-1126's approved plan, part keep-sound: "Play on the call's line opens
 * the app's file viewer", a failed write "never ends the call; its line says
 * the sound is incomplete", and "a switch in Settings, Intelligence, Live
 * voice, off when it ships" (docs/live-voice/kept-sound.md). The wait's
 * looks are the captain's own rule for one longer than an instant.
 */

const CALL: KeptCall = {
  callId: "0b7e6a52-3c1d-4f7e-9a80-5d2f1c9e4b36",
  startedAt: Date.UTC(2026, 11, 20, 9, 5),
  lengthMs: 95_000,
  pieces: 1,
  sound: { plays: true, incomplete: false },
};
const VIEW = {
  id: "0123456789abcdef0123456789abcdef",
  url: "app-frame://view-0123456789abcdef0123456789abcdef/",
  kind: "sound",
  type: "audio/wav",
  name: "Call 2026-12-20 20.05.wav",
  bytes: 6_080_044,
} as const;

let bridge: FakeBridge;
let mount: HTMLDivElement;
let root: Root;

beforeEach(() => {
  bridge = fakeBridge(freshHome());
  Object.defineProperty(window, "infinitary", { value: bridge.api, configurable: true });
  mount = document.createElement("div");
  document.body.append(mount);
  root = createRoot(mount);
});
afterEach(() => {
  root.unmount();
  mount.remove();
});

const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === label,
  );

/** The call's line, opened, with its words read. */
async function openLine(call: KeptCall) {
  bridge.answer("inf:calls:words", {
    pieces: [{ who: "captain", text: "What is left for today?", atMs: 1_200 }],
  });
  bridge.answer("inf:cards:view-close", { ok: true });
  flushSync(() => root.render(<CallLine call={call} />));
  const head = await shown("[data-call-head]");
  // An earlier test may have left the line open: the window remembers which are.
  if (head.getAttribute("aria-expanded") !== "true") head.click();
  await shown(".conversation-call-words li");
}

test("opens the call's sound in the file viewer, saves it, and gives focus back to Play", async () => {
  bridge.answer("inf:calls:view-sound", VIEW);
  bridge.answer("inf:calls:save-sound", {
    savedAs: VIEW.name,
    path: `/Users/captain/Downloads/${VIEW.name}`,
  });
  await openLine(CALL);
  button(m.uiPictureViewerPlay())?.click();

  const viewer = await shown("[data-file-viewer]");
  expect(viewer.querySelector("[data-file-viewer-name]")?.textContent).toBe(
    m.shellConversationCallAt({
      time: formatTime(CALL.startedAt, { hour: "numeric", minute: "2-digit" }),
    }),
  );
  await shown('[data-file-viewer] iframe[data-file-view-frame="sound"]');
  viewer.querySelector<HTMLButtonElement>("[data-file-viewer-save]")?.click();
  await expect.poll(() => viewer.textContent).toContain(VIEW.name);
  expect(bridge.requests("inf:calls:save-sound")).toEqual([[CALL.callId]]);

  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await expect.poll(() => document.querySelector("[data-file-viewer]")).toBeNull();
  expect(document.activeElement).toBe(button(m.uiPictureViewerPlay()));
  expect(bridge.requests("inf:cards:view-close")).toEqual([[VIEW.id]]);
});

test("shows Play as busy only once opening takes longer than an instant, and says when it failed", async () => {
  let refuse = () => {};
  bridge.answer(
    "inf:calls:view-sound",
    () =>
      new Promise((resolve) => {
        refuse = () => resolve({ refused: "unreadable" });
      }),
  );
  await openLine(CALL);
  const play = button(m.uiPictureViewerPlay());
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    flushSync(() => play?.click());
    flushSync(() => vi.advanceTimersByTime(99));
    expect(play?.getAttribute("aria-busy")).toBeNull();
    flushSync(() => vi.advanceTimersByTime(1));
    expect(play?.getAttribute("aria-busy")).toBe("true");
  } finally {
    vi.useRealTimers();
  }
  play?.click();
  expect(bridge.requests("inf:calls:view-sound")).toHaveLength(1);

  refuse();
  const failed = await shown('.conversation-call-actions [role="alert"]');
  expect(failed.textContent).toBe(CARD_FILE_WORDS.openFailed);
  expect(play?.getAttribute("aria-busy")).toBeNull();
  expect(document.querySelector("[data-file-viewer]")).toBeNull();
});

/**
 * "From another computer's window too" (INF-1149): a paired browser is one,
 * and it plays no file (docs/browser-door.md), so its viewer offers Save.
 */
test("offers Save where the window cannot play the call's sound", async () => {
  bridge.answer("inf:calls:view-sound", { refused: "not-viewable" });
  bridge.answer("inf:calls:save-sound", { savedAs: VIEW.name, path: "" });
  await openLine(CALL);
  button(m.uiPictureViewerPlay())?.click();

  const viewer = await shown("[data-file-viewer]");
  await expect.poll(() => viewer.textContent).toContain(m.uiFileViewerNotViewable());
  viewer.querySelector<HTMLButtonElement>("[data-file-viewer-save]")?.click();
  await expect.poll(() => viewer.textContent).toContain(VIEW.name);
  expect(bridge.requests("inf:calls:save-sound")).toEqual([[CALL.callId]]);
});

test("says a call's sound is incomplete, and offers no Play where there is none", async () => {
  await openLine({ ...CALL, sound: { plays: true, incomplete: true } });
  expect(mount.textContent).toContain(m.shellConversationCallSoundIncomplete());
  expect(button(m.uiPictureViewerPlay())).toBeDefined();

  const { sound: _none, ...silent } = CALL;
  flushSync(() => root.render(<CallLine call={silent} />));
  expect(mount.textContent).not.toContain(m.shellConversationCallSoundIncomplete());
  expect(button(m.uiPictureViewerPlay())).toBeUndefined();
});

const VOICES: LiveVoiceView = {
  pick: null,
  state: "none",
  models: [],
  geminiKey: "none",
  approvals: {},
  approvalVersion: 1,
};
const keepSound = () =>
  document.querySelector<HTMLButtonElement>('[data-setting="live-voice-sound"] [role="switch"]');

test("keeps no sound on a new home, and turns on and off from Live voice", async () => {
  bridge.answer("inf:settings:live-voice", VOICES);
  bridge.answer("inf:settings:live-voice:sound:set", ({ on }) => ({ on }));
  useShellStore.setState({ callsShown: true });
  flushSync(() => root.render(<LiveVoiceGroup />));
  await shown('[data-setting="live-voice-sound"]');
  expect(keepSound()?.getAttribute("aria-checked")).toBe("false");

  keepSound()?.click();
  await expect.poll(() => keepSound()?.getAttribute("aria-checked")).toBe("true");
  keepSound()?.click();
  await expect.poll(() => keepSound()?.getAttribute("aria-checked")).toBe("false");
  expect(bridge.requests("inf:settings:live-voice:sound:set")).toEqual([
    [{ on: true }],
    [{ on: false }],
  ]);
});

/**
 * The approval says a call's sound "is kept only while Keep the sound of calls
 * is on", so the switch reads Off once the first mate's computer has it, and
 * never on the press alone (docs/live-voice/kept-sound.md, "The switch").
 */
test.each([
  { answer: "made", checked: "false", words: null },
  { answer: "refused", checked: "true", words: m.settingsSaveFailed() },
  { answer: "lost", checked: "true", words: m.phoneJoinUnconfirmed() },
])("says a call's sound is still kept until Off is answered: $answer", async (each) => {
  let answer = () => {};
  bridge.answer("inf:settings:live-voice", VOICES);
  bridge.answer("inf:settings:live-voice:sound", { on: true });
  bridge.answer(
    "inf:settings:live-voice:sound:set",
    ({ on }) =>
      new Promise((resolve, reject) => {
        answer = () => {
          if (each.answer === "made") return resolve({ on });
          const why = new Error("the first mate's computer is out of reach");
          if (each.answer === "lost") {
            why.name = LOST_ANSWER;
            // It stays out of reach, so the saved value cannot be read again either.
            bridge.answer("inf:settings:live-voice:sound", () => Promise.reject(why));
          }
          reject(why);
        };
      }),
  );
  useShellStore.setState({ callsShown: true });
  flushSync(() => root.render(<LiveVoiceGroup />));
  const row = await shown('[data-setting="live-voice-sound"]');
  await expect.poll(() => keepSound()?.getAttribute("aria-checked")).toBe("true");

  keepSound()?.click();
  await expect
    .poll(() => row.querySelector("[data-working]")?.textContent)
    .toBe(m.uiButtonPending());
  expect(keepSound()?.getAttribute("aria-checked")).toBe("true");

  await expect
    .poll(() => bridge.requests("inf:settings:live-voice:sound:set"))
    .toEqual([[{ on: false }]]);
  answer();
  await expect.poll(() => row.querySelector("[data-working]")).toBeNull();
  expect(keepSound()?.getAttribute("aria-checked")).toBe(each.checked);
  const said = row.querySelector('[role="alert"]')?.textContent ?? null;
  if (each.words === null) expect(said).toBeNull();
  else expect(said).toContain(each.words);
});
