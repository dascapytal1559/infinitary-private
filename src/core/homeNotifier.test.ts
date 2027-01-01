import { cardLevelOf, wireCardLevel } from "@shared/cardLevel";
import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { startHomeNotifier } from "./homeNotifier";
import type { HostNotifications } from "./host";
import { hostCard } from "./orchestrator/hostCards";
import { ask, fixture, scriptFolder } from "./secrets/settingsTestKit";
import { openDatabase, openInMemoryDatabase } from "./storage/db";
import { SettingsStore } from "./storage/settingsStore";

/**
 * The captain's ask, with their alert policy's levels: a computer notifies for
 * Disaster and Urgent cards, for every card or for none, as Settings chooses,
 * and only a Disaster plays a sound.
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

  /**
   * One settings record, what its computer posts, as [card, whether it plays the sound], and what its
   * paired browser is sent, with nobody at a computer.
   */
  function computer() {
    const db = openInMemoryDatabase();
    const settings = new SettingsStore(db);
    const posted: [string | undefined, boolean][] = [];
    const show: HostNotifications["show"] = (notice) =>
      posted.push([notice.cardId, notice.priority === true]);
    const sent: { cardId: string; wanted: () => boolean }[] = [];
    let shown: Card[] = [];
    const { notifier: home } = startHomeNotifier({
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
      browsers: {
        any: () => true,
        send: ({ cardId }, wanted) => void sent.push({ cardId, wanted }),
      },
      stack: () => shown,
      board: () => {
        throw new Error("No phone reads the board.");
      },
      homeName: () => "Mac mini",
      // No card broadcast waits in this window-only notifier.
      settle: () => {},
    });
    // The stack holds what was last broadcast.
    const notifier = {
      observe: (cards: Card[]) => {
        shown = cards;
        home.observe(cards);
      },
    };
    notifier.observe([]);
    return {
      db,
      settings,
      notifier,
      posted,
      sent,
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

  it("posts a Disaster with sound and no Normal card until the person chooses", () => {
    expect(computer().day()).toEqual([["incident", true]]);
  });

  it("posts every card and answered reply for Every card, with sound for the Disaster alone", () => {
    const { settings, day } = computer();
    settings.setNotifications(true, "every");
    expect(day()).toEqual([
      ["decision", false],
      ["incident", true],
      ["decision", false],
      ["incident", false],
    ]);
  });

  // The captain's alert policy: a Disaster with sound, Urgent without, High and Normal none.
  it("posts an Urgent card without sound under Disaster and Urgent cards, and a High or Normal one never", () => {
    const { settings, notifier, posted } = computer();
    const high: Card = { ...decision, id: "launch", level: "front" };
    const urgent: Card = { ...decision, id: "search", level: "high" };
    const disaster: Card = { ...incident, level: "urgent" };
    const arrive = () => {
      posted.length = 0;
      notifier.observe([]);
      notifier.observe([decision, high, urgent, disaster]);
      return [...posted];
    };
    expect(arrive()).toEqual([
      ["search", false],
      ["incident", true],
    ]);
    // The task behind the shown card goes up, so its card turns High, which is no news. Urgent is.
    posted.length = 0;
    notifier.observe([{ ...decision, level: "front" }, high, urgent, disaster]);
    expect(posted).toEqual([]);
    notifier.observe([{ ...decision, level: "high" }, high, urgent, disaster]);
    expect(posted).toEqual([["decision", false]]);
    settings.setNotifications(false);
    expect(arrive()).toEqual([]);
  });

  // The same plan: a card that ended is Normal, whatever mark its author had put on it.
  it("posts an ended card that was a Disaster under Every card alone, without sound", () => {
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

  /** A card with the level the home stamps on it, its task being a Normal one. */
  const onStage = (card: Card): Card => ({ ...card, ...wireCardLevel(cardLevelOf(card, 2)) });

  /** A real secret use's approval card, as the app raises it while a crewmate waits on it. */
  async function approvalCard(): Promise<Card> {
    const secrets = fixture();
    await secrets.put("release-key");
    const script = await scriptFolder();
    await ask(secrets, script, "task-dns", "the signed build", ["/bin/sh", script.script]);
    const [raised] = secrets.up();
    if (!raised) throw new Error("The use raised no approval card.");
    return onStage({ ...hostCard(raised), createdAt: 1_797_528_162_254 });
  }

  // The captain's alert policy takes the app's permissions out of what notifies.
  it("posts a secret approval under Every card alone, without sound, and nothing when off", async () => {
    const approval = await approvalCard();
    const { settings, notifier, posted } = computer();
    const arrives = () => {
      posted.length = 0;
      notifier.observe([]);
      notifier.observe([approval]);
      return [...posted];
    };
    expect(arrives()).toEqual([]);
    settings.setNotifications(true, "every");
    expect(arrives()).toEqual([[approval.id, false]]);
    settings.setNotifications(false);
    expect(arrives()).toEqual([]);
  });

  // The task's goal: "A paired browser is notified only for the cards the captain's which-cards-notify choice covers."
  it("sends a paired browser the cards the choice covers, a card that rises into it included", async () => {
    const approval = await approvalCard();
    const stall = onStage({
      ...decision,
      id: "card-stall-t1",
      author: "host",
      actions: [{ id: "restart", label: "Start it again", default: true }],
    });
    const { settings, notifier, posted, sent } = computer();
    const urgent: Card = { ...decision, id: "search", level: "high" };
    const arrive = () => {
      sent.length = 0;
      posted.length = 0;
      notifier.observe([]);
      notifier.observe([decision, urgent, incident, approval, stall]);
      return sent.map(({ cardId }) => cardId).sort();
    };
    // A stalled task's card is Urgent and a secret approval High, here as on the computer itself.
    expect(arrive()).toEqual([stall.id, "incident", "search"]);
    expect(posted).toContainEqual([stall.id, false]);
    // The browser was never sent the Normal card, so its rise to Urgent is the first it hears of it.
    sent.length = 0;
    notifier.observe([{ ...decision, level: "front" }, urgent, incident, approval, stall]);
    expect(sent).toEqual([]);
    notifier.observe([{ ...decision, level: "high" }, urgent, incident, approval, stall]);
    expect(sent.map(({ cardId }) => cardId)).toEqual(["decision"]);
    settings.setNotifications(true, "every");
    expect(arrive()).toEqual([approval.id, stall.id, "decision", "incident", "search"].sort());
    settings.setNotifications(false);
    expect(arrive()).toEqual([]);
  });

  // The same goal, for a push its service asked to send later (docs/browser-door.md, "Where a card is posted").
  it("drops a paired browser's later try once the choice no longer covers the card", () => {
    const { settings, notifier, sent } = computer();
    settings.setNotifications(true, "every");
    notifier.observe([decision]);
    expect(sent.map(({ cardId, wanted }) => [cardId, wanted()])).toEqual([["decision", true]]);
    settings.setNotifications(true, "priority");
    expect(sent.map(({ wanted }) => wanted())).toEqual([false]);
  });

  // The plan keeps every saved choice: the narrower one is saved by the name it had before there were four levels.
  it("reads the choice an earlier build saved, after a restart, as it was saved", () => {
    for (const cards of ["priority", "every"] as const) {
      const dir = scratchDir("infinitary-notify-choice-");
      const db = openDatabase(dir);
      const save = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
      save.run("notifications", "true");
      save.run("notification-cards", JSON.stringify(cards));
      db.close();
      const reopened = openDatabase(dir);
      try {
        expect(new SettingsStore(reopened).getNotifications()).toEqual({ enabled: true, cards });
      } finally {
        reopened.close();
      }
    }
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
