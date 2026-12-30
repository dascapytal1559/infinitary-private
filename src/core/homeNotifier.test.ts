import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { startHomeNotifier } from "./homeNotifier";
import type { HostNotifications } from "./host";
import { hostCard } from "./orchestrator/hostCards";
import { ask, fixture, scriptFolder } from "./secrets/settingsTestKit";
import { openInMemoryDatabase } from "./storage/db";
import { SettingsStore } from "./storage/settingsStore";

/**
 * The captain's ask, with their later plan for one level on every card: a
 * computer notifies for Urgent and High cards, for every card or for none, as
 * Settings chooses, and only an Urgent one plays a sound.
 */
describe("which cards this computer notifies for", () => {
  const decision: Card = {
    id: "decision",
    author: "firstmate",
    priority: 30,
    title: "Two ways to fix the flaky test",
    meta: "firstmate",
    body: "<p>Mock the clock, or await the queue.</p>",
    actions: [],
    status: "ready",
    createdAt: 1_797_528_162_254,
  };
  const incident: Card = {
    ...decision,
    id: "incident",
    priorityCard: true,
    title: "The trading engine stopped",
  };

  /** One settings record and what its computer posts, as [card, whether it plays the sound]. */
  function computer() {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const posted: [string | undefined, boolean][] = [];
    const show: HostNotifications["show"] = (notice) =>
      posted.push([notice.cardId, notice.priority === true]);
    const { notifier } = startHomeNotifier({
      host: { notifications: { supported: () => true, focused: () => false, show } },
      settings,
      devices: {
        pushTargets: () => [],
        forgetPush: () => {},
        letterBoxes: () => [],
        noteLetterRead: () => {},
        takeLetter: () => {},
      } as unknown as Parameters<typeof startHomeNotifier>[0]["devices"],
      relayUrl: undefined,
      phonePushKeys: { has: () => false, send: () => Promise.reject(new Error("No phone.")) },
      tasks: { get: () => undefined as never },
      repos: { get: () => undefined as never },
      cardStore: { messages: () => [] },
      stack: () => [],
      board: () => {
        throw new Error("No phone reads the board.");
      },
      homeName: () => "Mac mini",
      // No card broadcast waits in this window-only notifier.
      settle: () => {},
    });
    notifier.observe([]);
    return {
      db,
      settings,
      notifier,
      posted,
      /** Both cards arrive, then the captain's reply under each is answered. */
      day: () => {
        posted.length = 0;
        notifier.observe([]);
        notifier.observe([decision, incident]);
        notifier.observe([
          { ...decision, awaiting: "answer" },
          { ...incident, awaiting: "answer" },
        ]);
        notifier.observe([decision, incident]);
        return posted;
      },
    };
  }

  it("posts an Urgent card with sound and no Normal one until the person chooses", () => {
    expect(computer().day()).toEqual([["incident", true]]);
  });

  it("posts every card and answered reply for Every card, with sound for the Urgent card alone", () => {
    const { settings, day } = computer();
    settings.setNotifications(true, "every");
    expect(day()).toEqual([
      ["decision", false],
      ["incident", true],
      ["decision", false],
      ["incident", false],
    ]);
  });

  // The captain's plan for one level on every card: Urgent with sound, High without, Normal none.
  it("posts a High card without sound under Urgent and High cards, and a Normal one never", () => {
    const { settings, notifier, posted } = computer();
    const high: Card = { ...decision, id: "search", level: "high" };
    const urgent: Card = { ...incident, level: "urgent" };
    const arrive = () => {
      posted.length = 0;
      notifier.observe([]);
      notifier.observe([decision, high, urgent]);
      return [...posted];
    };
    expect(arrive()).toEqual([
      ["search", false],
      ["incident", true],
    ]);
    // The task behind the shown card goes up to High, so its card does too.
    posted.length = 0;
    notifier.observe([{ ...decision, level: "high" }, high, urgent]);
    expect(posted).toEqual([["decision", false]]);
    settings.setNotifications(false);
    expect(arrive()).toEqual([]);
  });

  // The same plan: a card that ended is Normal, whatever mark its author had put on it.
  it("posts an ended card that was Urgent under Every card alone, without sound", () => {
    const { settings, notifier, posted } = computer();
    const ended: Card = {
      ...incident,
      ended: { by: "host", at: 2, line: "The engine is back, so nothing was done.", note: true },
    };
    const arrive = () => {
      posted.length = 0;
      notifier.observe([]);
      notifier.observe([ended]);
      return [...posted];
    };
    expect(arrive()).toEqual([]);
    settings.setNotifications(true, "every");
    expect(arrive()).toEqual([["incident", false]]);
  });

  /** A real secret use's approval card, as the app raises it while a crewmate waits on it. */
  async function approvalCard(): Promise<Card> {
    const secrets = fixture();
    await secrets.put("release-key");
    const script = await scriptFolder();
    await ask(secrets, script, "task-dns", "the signed build", ["/bin/sh", script.script]);
    const [raised] = secrets.up();
    if (!raised) throw new Error("The use raised no approval card.");
    return { ...hostCard(raised), createdAt: 1_797_528_162_254 };
  }

  // A review after a sync found the computer quiet for a secret approval under
  // its narrower choice, while the phone is pushed one at once (docs/phone-push.md).
  it("posts a secret approval without sound under Urgent and High cards and under Every card, and nothing when off", async () => {
    const approval = await approvalCard();
    const { settings, notifier, posted } = computer();
    const arrives = () => {
      posted.length = 0;
      notifier.observe([]);
      notifier.observe([approval]);
      return [...posted];
    };
    expect(arrives()).toEqual([[approval.id, false]]);
    settings.setNotifications(true, "every");
    expect(arrives()).toEqual([[approval.id, false]]);
    settings.setNotifications(false);
    expect(arrives()).toEqual([]);
  });

  it("keeps a switch turned off before the choice existed off, and posts again once one is picked", () => {
    const { db, settings, day } = computer();
    // As the on/off switch saved it.
    db.prepare("INSERT INTO settings (key, value) VALUES ('notifications', 'false')").run();
    expect(day()).toEqual([]);
    settings.setNotifications(true, "priority");
    expect(day()).toEqual([["incident", true]]);
  });
});
