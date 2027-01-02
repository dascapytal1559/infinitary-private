import type { HomeRestartOffer, HomeUpdate } from "@shared/homeUpdate";
import * as m from "@shared/i18n/messages.generated";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { HomeUpdateIndicator } from "../../src/renderer/src/app/HomeUpdateNotice";
import { useHomeUpdateState } from "../../src/renderer/src/app/homeUpdateState";
import { useShellStore } from "../../src/renderer/src/app/store";
import { setUpdateNoticeOpen } from "../../src/renderer/src/app/updateState";
import type { ViewMac } from "../../src/renderer/src/devices/viewWords";
import { HomeUpdateRow } from "../../src/renderer/src/settings/HomeUpdateRow";
import { fakeBridge } from "./bridge";
import { speak } from "./languageSweep";
import { openSize } from "./window";
import "../../src/renderer/src/design/styles.css";

/**
 * The ask: "This used to show you how many commits we can access if we chose
 * to build and restart", which a window on another computer had lost. Its
 * notice and that computer's Settings row draw the fork's graph, and Restart
 * to latest asks once before that computer builds and restarts.
 */
const NOW = 1_800_000_000_000;
const RUNNING = "a".repeat(40);
const MAIN = "b".repeat(40);
const HOME: ViewMac = {
  role: "view",
  name: "Mac mini",
  address: "192.168.1.20",
  joinedAt: NOW,
  contact: "in-reach",
  readOnly: null,
  heardAt: null,
  caughtUp: 1,
  homeUpdates: true,
  homeUpdateChecks: true,
};
const READY: HomeUpdate = {
  version: "0.8.25",
  channel: "stable",
  offered: null,
  step: "elsewhere",
  waitingFor: [],
  stops: { tasks: [], jobs: 0 },
  problem: "This copy is updated at the computer itself, not from afar.",
  checkedAt: NOW,
  restart: { running: RUNNING, main: MAIN, ahead: true },
  fork: {
    running: { commit: "aaaaaaa", at: NOW },
    main: { commit: "bbbbbbb", at: NOW },
    built: null,
    behind: 20,
    unbuilt: 20,
    building: false,
    failed: false,
    newOnMain: [{ commit: "bbbbbbb", subject: "fix(cards): keep a picture its own size" }],
    upstream: null,
  },
};
const OFFER: NonNullable<HomeRestartOffer["offer"]> = {
  id: "offer-1",
  target: MAIN,
  running: RUNNING,
  built: false,
  stops: { tasks: ["Night sweep"], jobs: 0 },
  waitMinutes: 90,
  expiresAt: NOW,
};
const TAKEN: HomeUpdate = {
  ...READY,
  restart: {
    running: RUNNING,
    main: MAIN,
    ahead: true,
    run: { id: OFFER.id, target: MAIN, state: "building", percent: 10, at: NOW },
  },
};

beforeEach(openSize);
const drawn: (() => void)[] = [];
const clear = () => {
  for (const end of drawn.splice(0)) end();
  setUpdateNoticeOpen(false);
};
afterEach(() => {
  clear();
  useHomeUpdateState.setState({ update: null, armPending: false, graphProblem: null });
  speak("en");
});

function draw(what: React.ReactNode, style: string): HTMLElement {
  const host = document.createElement("div");
  host.style.cssText = style;
  document.body.append(host);
  const root = createRoot(host);
  drawn.push(() => {
    root.unmount();
    host.remove();
  });
  flushSync(() => root.render(what));
  return host;
}

function drawNotice(): HTMLElement {
  useHomeUpdateState.setState({ update: READY });
  setUpdateNoticeOpen(true);
  return draw(
    <HomeUpdateIndicator mac={HOME} />,
    "position: absolute; top: 0; left: 600px; width: 40px; height: 40px;",
  );
}
const drawRow = () => draw(<HomeUpdateRow mac={HOME} checks />, "width: 680px;");
const focused = () => document.activeElement?.textContent;

test("the notice and the row draw the counts, and Restart to latest asks once by keyboard", async () => {
  const bridge = fakeBridge({
    "inf:home-update:status": READY,
    "inf:home-update:restart-offer": { home: READY, offer: OFFER, problem: null },
    "inf:home-update:restart": { home: TAKEN, started: true, problem: null },
  });
  Object.assign(window, { infinitary: bridge.api });
  const notice = drawNotice();
  await expect.poll(focused).toBe("Restart to latest");
  expect(notice.textContent).toContain("+20");
  expect(notice.textContent).not.toContain("not from afar");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => useShellStore.getState().settingsSection).toBe("general");
  clear();

  const row = drawRow();
  expect(row.textContent).toContain("+20");
  await expect.poll(() => row.querySelector("[data-home-update-confirm]")).not.toBeNull();
  expect(row.querySelector('[data-update-action="latest"]'), "one button answers").toBeNull();
  // Not now gives the button and the focus back, and nothing was started.
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => document.activeElement?.getAttribute("data-update-action"))
    .toBe("latest");
  expect(bridge.requests("inf:home-update:restart")).toEqual([]);

  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => document.activeElement?.hasAttribute("data-home-update-confirm"))
    .toBe(true);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => row.textContent).toContain("Building bbbbbbb on Mac mini.");
  expect(bridge.requests("inf:home-update:restart")).toEqual([
    [{ offer: OFFER.id, target: MAIN, running: RUNNING }],
  ]);
  expect(bridge.requests("inf:home-update:install")).toEqual([]);
  expect(row.querySelector('[data-update-action="later"]')?.textContent).toContain(
    "Cancel restart",
  );
});

test("a confirmation whose answer was lost is taken where that computer runs it", async () => {
  let status = READY;
  const bridge = fakeBridge({
    "inf:home-update:status": () => status,
    "inf:home-update:restart-offer": { home: READY, offer: OFFER, problem: null },
    "inf:home-update:restart": () => {
      status = TAKEN;
      throw new Error("The connection dropped.");
    },
  });
  Object.assign(window, { infinitary: bridge.api });
  useHomeUpdateState.setState({ update: READY });
  const row = drawRow();
  await userEvent.click(row.querySelector('[data-update-action="latest"]') as HTMLElement);
  await expect.poll(() => row.querySelector("[data-home-update-confirm]")).not.toBeNull();
  await userEvent.click(row.querySelector("[data-home-update-confirm]") as HTMLElement);
  await expect.poll(() => row.textContent).toContain("Building bbbbbbb on Mac mini.");
  expect(row.textContent).not.toContain("The connection dropped.");
});

test("a pressed count asks that computer for its card, and says so where none came up", async () => {
  const bridge = fakeBridge({ "inf:home-update:status": READY });
  Object.assign(window, { infinitary: bridge.api });
  const notice = drawNotice();
  await expect.poll(focused).toBe("Restart to latest");
  await userEvent.click(notice.querySelector("[data-fork-span] button") as HTMLElement);
  await expect.poll(() => bridge.requests("inf:build-changes:show")).toHaveLength(1);
  await expect.poll(() => notice.textContent).toContain(m.updateForkChangesFailed());
});

test.each(m.CATALOG_LANGUAGES)("the notice keeps its buttons inside in %s", async (tag) => {
  speak(tag);
  Object.assign(window, { infinitary: fakeBridge({ "inf:home-update:status": READY }).api });
  const host = drawNotice();
  await expect.poll(() => host.querySelector('[data-update-action="latest"]')).not.toBeNull();
  await document.fonts.ready;
  const notice = host.querySelector("[data-home-update-notice]") as HTMLElement;
  await Promise.all(notice.getAnimations().map((motion) => motion.finished));
  const box = notice.getBoundingClientRect();
  for (const button of notice.querySelectorAll("button")) {
    const at = button.getBoundingClientRect();
    expect(at.left).toBeGreaterThanOrEqual(box.left + 14);
    expect(at.right).toBeLessThanOrEqual(box.right - 14);
  }
});
