import type { HomeRestartRun, HomeUpdate } from "@shared/homeUpdate";
import { describe, expect, it } from "vitest";
import { homeNoticeParts, homeUpdateOffersUpdate } from "../settings/homeUpdateWords";
import { homeForkStep } from "./homeForkStep";

/**
 * The ask: a window that controls a computer running a build of the fork
 * shows how many commits Restart to latest would bring, as that computer's
 * own window does. Its one button is Restart to latest, never Update, which
 * would install whatever build is kept there.
 */
const MAIN = "b".repeat(40);
const ready: HomeUpdate = {
  version: "0.8.25",
  channel: "stable",
  offered: "0.8.25",
  step: "offered",
  waitingFor: [],
  stops: { tasks: [], jobs: 0 },
  problem: null,
  restart: { running: "a".repeat(40), main: MAIN, ahead: true },
  fork: {
    running: { commit: "aaaaaaa", at: 1 },
    main: { commit: "bbbbbbb", at: 2 },
    built: null,
    behind: 20,
    unbuilt: 20,
    building: false,
    failed: false,
    newOnMain: [],
    upstream: null,
  },
};
const during = (run: Partial<HomeRestartRun> & Pick<HomeRestartRun, "state">): HomeUpdate => ({
  ...ready,
  restart: {
    running: "a".repeat(40),
    main: MAIN,
    ahead: true,
    run: { id: "offer-1", target: MAIN, at: 3, ...run },
  },
});
const at = (update: HomeUpdate, more: Partial<Parameters<typeof homeForkStep>[1]> = {}) => {
  const step = homeForkStep(update, { name: "Mac mini", checkFailed: false, ...more });
  return step && [step.active ? step.headline : null, step.primary?.action ?? null];
};

describe("the fork's graph of the first mate's computer", () => {
  it("offers Restart to latest while main is ahead, never the kept build's Update", () => {
    expect(at(ready)).toEqual([null, "latest"]);
    expect(homeUpdateOffersUpdate(ready)).toBe(false);
    expect(homeNoticeParts(ready, true).home).toBe(true);
    const current: HomeUpdate = {
      ...ready,
      restart: { running: MAIN, main: MAIN, ahead: false },
    };
    expect(at(current)).toEqual([null, null]);
    expect(homeNoticeParts(current, true).home).toBe(false);
    // Any other copy keeps its own line and buttons.
    const { fork: _, ...plain } = ready;
    expect(at(plain)).toBeNull();
    expect(homeUpdateOffersUpdate(plain)).toBe(true);
  });

  it("follows the confirmed run, with Cancel restart until the installer has the build", () => {
    expect(at(during({ state: "building", percent: 40 }))).toEqual([
      "Building bbbbbbb on Mac mini.",
      "later",
    ]);
    const waiting = during({ state: "waiting", waitingFor: ["Night sweep"] });
    expect(homeForkStep(waiting, { name: "Mac mini", checkFailed: false })).toMatchObject({
      state: "saving",
      waiting: ["Night sweep"],
      primary: { action: "later" },
    });
    expect(at(during({ state: "saving" }))?.[1]).toBe("later");
    expect(at(during({ state: "restarting" }))).toEqual(["Restarting Mac mini.", null]);
    expect(at(during({ state: "saving" }), { away: "restarting" })).toEqual([
      "Restarting Mac mini.",
      null,
    ]);
    expect(at(during({ state: "failed", problem: "main moved." }))).toEqual([
      "main moved.",
      "latest",
    ]);
  });
});
