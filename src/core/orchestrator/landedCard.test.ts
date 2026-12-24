/**
 * The Landed card (docs/card-authoring.md, "The Landed card"), from the
 * design the captain picked on INF-671's card ("steve's design resonates
 * with me", then "build it here"): a change that merged on its own stops
 * being a card of its own and becomes one line on a single Landed card,
 * which waits behind decisions; one Got it clears the lines that were on
 * screen when the captain opened it, and lines that merged while they read
 * stay for next time. Each case drives a real CardService over one database
 * (tests/helpers/cardServiceHarness.ts) and reads the stack it pushes.
 */
import type { Card } from "@shared/cards";
import { SETTLE_FACT_VALUE_CLASS, SETTLE_FACTS_OPEN, splitSettleFacts } from "@shared/settleFacts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { seedTask } from "../tasks/seedTask";
import type { CardService } from "./cardService";
import { isLandedCard, LANDED_CARD_PREFIX } from "./landedCard";

/** A crewmate's risk declaration, which makes a note with no buttons a story note. */
const STORY_RISK: Card["risk"] = {
  declared: {
    blast: { level: "low", why: "Two files in the meter" },
    behavior: { level: "low", why: "Corrects the unit" },
    undo: { level: "low", why: "A revert restores the old meter" },
    evidence: { level: "medium", why: "The meter test" },
    sensitivity: { level: "low", why: "No sign-in, data or release code" },
    novelty: { level: "low", why: "Edits the existing reading" },
    deps: { level: "low", why: "Nothing added" },
  },
};

const MERGED_AT = Date.UTC(2026, 11, 23, 14, 5);

/** A fact strip as the host appends it to a story note (`SettleFacts.strip`). */
const FACTS = `${SETTLE_FACTS_OPEN}<p class="inf-foot-line"><span data-fact="project"><span class="${SETTLE_FACT_VALUE_CLASS}">meterlab</span></span></p></div>`;

/** A merge time as the captain's clock shows it, worked out from the platform's own clock words. */
const clock = (minutes: number) =>
  new Date(MERGED_AT + minutes * 60_000).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

/**
 * A service whose story notes merged on their own at the times in `merged`
 * (task id to time), as `StoryNoteReads.landedAt` reads them from each
 * change's receipt; a task missing from it has not merged on its own.
 */
function landing() {
  // The captain reads the card half an hour after the first merge, the same day.
  const harness = setup(undefined, () => MERGED_AT + 30 * 60_000);
  const merged = new Map<string, number>();
  const service = () =>
    harness.make(() => FACTS, undefined, {
      landedAt: (card) => (card.taskId ? merged.get(card.taskId) : undefined),
    });
  const cards = service();
  /** A task with its story note on the stack, merged on its own `minutes` after MERGED_AT unless `mergedOnItsOwn` is false. */
  const story = (
    id: string,
    title: string,
    options: { minutes?: number; upkeep?: boolean; mergedOnItsOwn?: boolean } = {},
  ) => {
    seedTask(harness.tasks, {
      id,
      title,
      status: "idle",
      ...(options.upkeep ? { shape: { kind: "implement", internal_step: true } } : {}),
    });
    if (options.mergedOnItsOwn !== false)
      merged.set(id, MERGED_AT + (options.minutes ?? 0) * 60_000);
    const card = cards.emitCrewmateCard(
      id,
      { title, body: `<p>The story of ${title}.</p>`, actions: [], risk: STORY_RISK },
      "m",
    );
    cards.closeOut({ kind: "crewmate", taskId: id }, "report");
    return card;
  };
  const stack = () => {
    vi.runAllTimers();
    return harness.pushes.at(-1) ?? [];
  };
  const landed = () => stack().find((card) => isLandedCard(card.id));
  /** The app starts again over the same record: a new service reading the saved stack, and the stack it draws. */
  const restart = () => {
    const again = service();
    return { cards: again, stack: () => again.ended.stack() };
  };
  return { ...harness, cards, merged, story, stack, landed, restart };
}

/** The ids of the lines a Landed card body lists, in the order it draws them. */
function linesOf(card: Card | undefined): string[] {
  return [...(card?.body ?? "").matchAll(/data-landed-line="([^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
}

/** The captain sees the card as the stage drew it, as the window reports a sighting. */
function see(cards: CardService, card: Card) {
  cards.seenUpdate(card.id, card.lifecycleId ?? "", card.currentUpdateId ?? "");
}

describe("the Landed card", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("lists each change that merged on its own as a line on one card behind decisions, in their place (INF-671)", () => {
    const { cards, story, stack } = landing();
    const meter = story("t1", "The meter reads on time");
    const photos = story("t2", "The photos page loads in one step", { minutes: 4 });
    const failed = story("t3", "The upload retries once", { mergedOnItsOwn: false });
    const decision = cards.addFirstmateCard({
      title: "Which way?",
      body: "<p>Two ways to go.</p>",
      actions: [
        { id: "left", label: "Left" },
        { id: "right", label: "Right", default: true },
      ],
    });

    const shown = stack();
    const landed = shown.find((card) => isLandedCard(card.id));
    expect(shown.map((card) => card.id)).toEqual([decision, failed, landed?.id]);
    expect(linesOf(landed)).toEqual([meter, photos]);
    expect(landed?.title).toBe(`2 changes merged on their own since ${clock(0)}`);
    expect(landed?.body).toContain("<p>The story of The meter reads on time.</p>");
    // Each line keeps its note's radar and fact strip, the strip marked as the
    // line's so the stage never lifts it into the Landed card's own foot.
    expect(cards.get(meter)?.body).toContain(SETTLE_FACTS_OPEN);
    expect(landed?.body.match(/data-landed-radar/g)).toHaveLength(2);
    expect(landed?.body.match(/data-landed-facts/g)).toHaveLength(2);
    expect(splitSettleFacts(landed?.body ?? "")).toBeUndefined();
    // The notes stay open on their own tasks; only the stack draws them as lines.
    expect(cards.get(meter)).toBeDefined();
    expect(cards.get(photos)).toBeDefined();
  });

  // The captain's ask on INF-834: "let's not have \"5 more\". Let's just have the two sections."
  it("lists every change in its section with no fold, the changes the captain asked for before the crew's upkeep (INF-671, INF-834)", () => {
    const { story, landed } = landing();
    const asked = [
      "Fix the meter",
      "Fix the photos",
      "Fix the upload",
      "Fix the badge",
      "Fix the menu",
    ].map((title, at) => story(`a${at}`, title, { minutes: at }));
    const upkeep = [
      story("u0", "Update the test fixtures", { minutes: 10, upkeep: true }),
      story("u1", "Update the packages", { minutes: 11, upkeep: true }),
    ];

    const body = landed()?.body ?? "";
    const askedHead = body.indexOf("You asked for · 5");
    const upkeepHead = body.indexOf("Upkeep the crew started · 2");
    expect(askedHead).toBeGreaterThanOrEqual(0);
    expect(upkeepHead).toBeGreaterThan(askedHead);
    const at = (id: string) => body.indexOf(`data-landed-line="${id}"`);
    // Each line sits under its own section's head, in the order it merged.
    expect(asked.map(at).every((place) => askedHead < place && place < upkeepHead)).toBe(true);
    expect(upkeep.map(at).every((place) => place > upkeepHead)).toBe(true);
    expect([...asked, ...upkeep].map(at)).toEqual(
      [...asked, ...upkeep].map(at).sort((a, b) => a - b),
    );
    // The only disclosures are the seven lines' own stories: no fold hides a line.
    expect(body.match(/<details\b/g)).toHaveLength(7);
    expect(body.match(/<details class="inf-landed-line">/g)).toHaveLength(7);
  });

  it("reads the lines on screen when the captain opened the card with one Got it and keeps a change that merged meanwhile for next time (INF-671)", () => {
    const { cards, story, landed } = landing();
    const meter = story("t1", "The meter reads on time");
    const photos = story("t2", "The photos page loads in one step", { minutes: 1 });
    const opened = landed() as Card;
    see(cards, opened);
    const upload = story("t3", "The upload retries once", { minutes: 2 });

    const reading = landed() as Card;
    expect(reading.lifecycleId).toBe(opened.lifecycleId);
    expect(reading.title).toBe(`2 changes merged on their own since ${clock(0)}`);
    const body = reading.body;
    const rule = body.indexOf("data-landed-while");
    expect(rule).toBeGreaterThan(body.indexOf(`data-landed-line="${photos}"`));
    expect(body.indexOf(`data-landed-line="${upload}"`)).toBeGreaterThan(rule);
    expect(body).toContain("Got it clears the 2 above the line");

    cards.pressNote(reading, {
      id: "gesture-1",
      lifecycleId: reading.lifecycleId,
      offerId: reading.offerId,
    });
    expect(cards.get(meter)).toBeUndefined();
    expect(cards.get(photos)).toBeUndefined();
    expect(cards.get(upload)).toBeDefined();
    const next = landed() as Card;
    expect(next.lifecycleId).not.toBe(opened.lifecycleId);
    expect(linesOf(next)).toEqual([upload]);
    expect(next.title).toBe(`1 change merged on its own at ${clock(2)}`);
    expect(next.body).not.toContain("data-landed-while");
  });

  it("leaves the stack once its last line is read elsewhere (INF-671)", () => {
    const { cards, story, stack } = landing();
    const meter = story("t1", "The meter reads on time");
    expect(stack().map((card) => isLandedCard(card.id))).toEqual([true]);

    cards.pressNote(cards.get(meter) as Card);
    expect(stack()).toEqual([]);
  });

  // INF-861: the captain's "it still says my old message in the thread",
  // after which they chose "Start: a card per batch" on its card.
  it("gives each batch its own card, so a message written on one batch stays there and the next batch opens with no thread (INF-861)", () => {
    const { cards, story, landed } = landing();
    story("t1", "The meter reads on time");
    const first = landed() as Card;
    const asked = cards.addMessage(
      first.id,
      "captain",
      'In this card, in terms of layout, let\'s not have "5 more".',
    );
    cards.addMessage(
      first.id,
      "firstmate",
      "INF-834 takes the fold away.",
      undefined,
      undefined,
      undefined,
      false,
      {
        answersMessage: asked.id,
      },
    );
    const reading = landed() as Card;
    see(cards, reading);
    cards.pressNote(reading, {
      id: "gesture-1",
      lifecycleId: reading.lifecycleId,
      offerId: reading.offerId,
    });
    expect(landed()).toBeUndefined();

    const photos = story("t2", "The photos page loads in one step", { minutes: 5 });
    const next = landed() as Card;
    expect(linesOf(next)).toEqual([photos]);
    expect(next.id).not.toBe(first.id);
    expect(isLandedCard(next.id)).toBe(true);
    expect(cards.thread(next.id).messages).toEqual([]);
    expect(cards.thread(first.id).messages.map((message) => message.who)).toEqual([
      "captain",
      "firstmate",
    ]);
  });

  it("keeps one card for a batch while its lines come and go and across a restart (INF-861)", () => {
    const { cards, story, landed, restart } = landing();
    const meter = story("t1", "The meter reads on time");
    const batch = (landed() as Card).id;
    const photos = story("t2", "The photos page loads in one step", { minutes: 1 });
    expect((landed() as Card).id).toBe(batch);
    cards.pressNote(cards.get(meter) as Card);
    expect(linesOf(landed())).toEqual([photos]);
    expect((landed() as Card).id).toBe(batch);

    const again = restart();
    const shown = again.stack();
    expect(shown.map((card) => card.id)).toEqual([batch]);
    expect(linesOf(shown[0])).toEqual([photos]);
  });

  it("moves a card saved under the one id older builds gave every batch to a batch of its own, without its thread (INF-861)", () => {
    const { cards, cardStore, story, landed, restart } = landing();
    const meter = story("t1", "The meter reads on time");
    const batch = landed() as Card;
    // The stack as an older build saved it: the same card under the bare id, with the captain's old message.
    cardStore.resolve(batch.id, "close");
    cardStore.upsert({ ...batch, id: LANDED_CARD_PREFIX });
    cardStore.appendMessage({
      cardId: LANDED_CARD_PREFIX,
      who: "captain",
      text: 'In this card, in terms of layout, let\'s not have "5 more".',
      at: batch.createdAt,
    });

    const again = restart();
    const shown = again.stack();
    expect(shown).toHaveLength(1);
    const moved = shown[0] as Card;
    expect(isLandedCard(moved.id)).toBe(true);
    expect(moved.id).not.toBe(LANDED_CARD_PREFIX);
    expect(linesOf(moved)).toEqual([meter]);
    expect(again.cards.thread(moved.id).messages).toEqual([]);
    expect(again.cards.get(LANDED_CARD_PREFIX)).toBeUndefined();
    expect(cards.thread(LANDED_CARD_PREFIX).messages).toHaveLength(1);
  });
});
