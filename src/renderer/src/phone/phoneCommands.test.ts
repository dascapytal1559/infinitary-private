import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useShellStore } from "../app/store";
import { card, DECIDE, resetShell } from "../app/storeTestKit";

// The store loads first: reached through the commands it would build itself from slices that
// have not loaded yet.

import { runWindowCommand } from "../app/shellCommands";
import { useSharedCall } from "../call/callController";
import { panelPoint } from "../plugins/panelPoint";
import { followOpened, usePhoneStore } from "./phoneStore";

/**
 * What a press or a key asks from another tab at phone width (docs/browser-door.md,
 * "On a phone's screen"). The goals of the bugs fixed here: "Show all and Show every card
 * switch to Home and show the cards", and "the hold key does nothing there during a call".
 */

const aside: Card = card({
  id: "card-harbour",
  taskId: "task-harbour",
  title: "Choose the harbour for Friday",
  status: "ready",
  actions: DECIDE,
  minimized: true,
});
const minimize = vi.fn(async (_id: string, _aside: boolean) => ({ ok: true as const }));
const askCall = vi.fn(async (_ask: { kind: string }) => {});
/** The Tasks panel's own page, pressed by the person. */
const tasksPanel = () =>
  panelPoint("now", { reads: ["tasks.board"], gate: async () => true, frame: () => null });
const phone = () => usePhoneStore.getState();
let unfollow = () => {};

beforeEach(() => {
  minimize.mockClear();
  askCall.mockClear();
  vi.stubGlobal("window", {
    infinitary: { cards: { minimize, list: async () => [aside] }, voice: { askCall } },
  });
  vi.stubGlobal("document", {
    activeElement: null,
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  useShellStore.getState().applyCards([aside]);
  usePhoneStore.setState({ drawn: true, tab: "tasks" });
  unfollow = followOpened();
});
afterEach(() => {
  unfollow();
  useSharedCall.setState({ call: null });
  usePhoneStore.setState(usePhoneStore.getInitialState());
  resetShell();
  vi.unstubAllGlobals();
});

describe("Show all in a browser at phone width", () => {
  it("turns from Tasks to Home and brings the cards back", async () => {
    await expect(tasksPanel().showAllCards()).resolves.toBe(true);
    expect(phone().tab).toBe("home");
    expect(minimize.mock.calls).toEqual([["card-harbour", false]]);
  });

  it("runs as Show every card by its key, from any tab", () => {
    usePhoneStore.setState({ tab: "activity" });
    expect(runWindowCommand("cards.show-all", "key")).toBe(true);
    expect(phone().tab).toBe("home");
    expect(minimize.mock.calls).toEqual([["card-harbour", false]]);
  });

  it("leaves a task's record that stood over Tasks for Home", () => {
    useShellStore.getState().openRecord("task-harbour");
    expect(phone()).toMatchObject({ tab: "tasks", over: true });
    expect(runWindowCommand("cards.show-all", "key")).toBe(true);
    expect(phone()).toMatchObject({ tab: "home", over: false });
  });
});

it("a panel that starts the person's message turns to Home, where the message box is", async () => {
  usePhoneStore.setState({ tab: "panels" });
  await expect(tasksPanel().draft("About the tide table: ")).resolves.toBe(true);
  expect(phone().tab).toBe("home");
  expect(useShellStore.getState().inputText).toBe("About the tide table: ");
});

it("Hold my message holds the call from any tab, and stays on it", () => {
  useSharedCall.setState({
    call: {
      callId: "call-1",
      state: "live",
      liveSince: 0,
      muted: false,
      holding: false,
      heldOpen: false,
      working: 0,
      turns: [],
      armed: null,
    },
  });
  expect(runWindowCommand("call.hold", "key")).toBe(true);
  expect(askCall.mock.calls).toEqual([[{ kind: "message-hold" }]]);
  expect(phone().tab).toBe("tasks");
});
