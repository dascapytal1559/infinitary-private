import type { Card, CardMessage } from "@shared/cards";
import { endedLineOf } from "@shared/endedCard";
import { SMALLEST_WINDOW } from "@shared/smallestWindow";
import { describe, expect, it } from "vitest";
import { centeredRailsWidth } from "../../cards/cardGeometry";
import type { ShellLayout } from "../shellLayout";
import { entryView, foldsThread, type PanelsBack, panelsBack, type ViewFacts } from "./entryView";

/**
 * What the shown entry gives up when a panel is asked into sight over it
 * (INF-3707: Find a task beside a wide card in the default 1200px window
 * opened the Tasks dock, the card folded the docks away, and the search's
 * caret went to the main message). The moves are the Show panels edge tabs'
 * (docs/card-authoring.md): the thread collapses, then the card returns to
 * regular, only as far as the docks need, and nothing where they cannot help.
 */

/** The Tasks dock expanded on the right rail, `max(300px, 20vw)` wide (design/styles.css). */
function tasksDocked(windowWidth: number): ShellLayout {
  const right = Math.max(300, 0.2 * windowWidth);
  const railsWidth = centeredRailsWidth(0, right);
  return { windowWidth, left: 0, right, railsWidth, panelsWidth: railsWidth };
}

/** A crewmate's card, as the host emits it: its width from the body's facts. */
function crewCard(width: Card["width"], extra: Partial<Card> = {}): Card {
  return {
    id: "card-costs",
    taskId: "task-costs",
    author: "crewmate",
    priority: 10,
    title: "What each model costs per turn", // i18n-exempt: not shown, test data
    meta: "crewmate",
    body: "<table><tr><th>Model</th><th>Per turn</th></tr><tr><td>Large</td><td>0.61</td></tr></table>",
    actions: [],
    status: "ready",
    createdAt: 1_765_000_000_000,
    ...(width ? { width } : {}),
    ...extra,
  };
}

/** The captain's reply on it, which opens its thread beside it. */
const REPLY: CardMessage = {
  id: 1,
  cardId: "card-costs",
  who: "captain",
  text: "Which one do I use for reviews?", // i18n-exempt: not shown, test data
  at: 1_765_000_060_000,
};

function factsAt(layout: ShellLayout, thread: boolean): ViewFacts {
  return {
    layout,
    threads: thread ? { "card-costs": [REPLY] } : {},
    closedThreadIds: [],
    cardDrags: {},
    defaultCardSize: "usual",
  };
}

function givenUp(card: Card, layout: ShellLayout, thread: boolean, maximized = false) {
  const facts = factsAt(layout, thread);
  return panelsBack(card, undefined, facts, entryView(card, undefined, facts, maximized));
}

describe("what the shown entry gives up for a panel asked into sight", () => {
  it("a wide card beside the Tasks dock in the default window returns to regular", () => {
    const expected: PanelsBack = { thread: false, regular: true };
    expect(givenUp(crewCard("wide"), tasksDocked(1200), false)).toEqual(expected);
  });

  it("a card with its thread open collapses the thread and keeps its width", () => {
    const expected: PanelsBack = { thread: true, regular: false };
    expect(givenUp(crewCard("regular"), tasksDocked(1200), true)).toEqual(expected);
  });

  it("a wide card with its thread open gives up both", () => {
    const expected: PanelsBack = { thread: true, regular: true };
    expect(givenUp(crewCard("wide"), tasksDocked(1200), true)).toEqual(expected);
  });

  it("gives up nothing where the docks do not fold", () => {
    const noDock: ShellLayout = {
      windowWidth: 1200,
      left: 0,
      right: 0,
      railsWidth: 0,
      panelsWidth: 0,
    };
    expect(givenUp(crewCard("wide"), noDock, false)).toBeNull();
  });

  it("gives up nothing in the smallest window, where even a regular card folds the docks", () => {
    const smallest = tasksDocked(SMALLEST_WINDOW.width);
    expect(givenUp(crewCard("wide"), smallest, false)).toBeNull();
    expect(givenUp(crewCard("regular"), smallest, true)).toBeNull();
  });

  it("gives up nothing while the card is maximized", () => {
    expect(givenUp(crewCard("wide"), tasksDocked(1200), false, true)).toBeNull();
  });

  it("an ended card keeps its thread, so it gives up nothing", () => {
    const reason = "The costs moved to the settings screen."; // i18n-exempt: not shown, test data
    const ended = crewCard("regular", {
      ended: {
        by: "crewmate",
        reason,
        at: 1_765_000_120_000,
        ...endedLineOf("crewmate", reason),
      },
    });
    expect(givenUp(ended, tasksDocked(1200), true)).toBeNull();
  });
});

/**
 * Intent: INF-1005, the thread beside a started task's record, which the
 * captain chose to see "open beside the record every time", with the widths
 * a card's thread takes.
 */
describe("a task record's thread", () => {
  const record = { ...crewCard("wide", { id: "record" }), recordTaskId: "task-costs" };
  const started = (layout: ShellLayout, folded: string[] = []): ViewFacts => ({
    ...factsAt(layout, false),
    threadTasks: new Set(["task-costs"]),
    foldedRecordThreads: folded,
  });
  const wide: ShellLayout = {
    windowWidth: 1440,
    left: 0,
    right: 0,
    railsWidth: 0,
    panelsWidth: 0,
  };

  it("opens with nothing said yet, placed as a card's open thread is", () => {
    for (const windowWidth of [1440, SMALLEST_WINDOW.width]) {
      const layout = { ...wide, windowWidth };
      const view = entryView(record, undefined, started(layout), false);
      const card = entryView(crewCard("wide"), undefined, factsAt(layout, true), false);
      expect(view.threadOpen).toBe(true);
      expect([view.home, view.card, view.thread]).toEqual([card.home, card.card, card.thread]);
    }
  });

  it("stays folded once folded, and a task never started has none", () => {
    const folded = entryView(record, undefined, started(wide, ["task-costs"]), false);
    expect([folded.recordThread, folded.threadOpen, folded.thread]).toEqual([true, false, 0]);
    const unstarted = entryView(record, undefined, factsAt(wide, false), false);
    expect([unstarted.recordThread, unstarted.threadOpen, unstarted.home]).toEqual([
      undefined,
      false,
      "none",
    ]);
  });

  it("folds for a panel asked into sight, as a card's thread does", () => {
    const facts = started(tasksDocked(1200));
    expect(
      panelsBack(record, undefined, facts, entryView(record, undefined, facts, false))?.thread,
    ).toBe(true);
  });
});

/**
 * The captain: "let's just make it so that this thread toggle button is always
 * available even if the crew is working." The field's toggle opens a thread
 * nobody wrote in; a card whose toggle is elsewhere, or that has no room
 * beside it, draws none (docs/card-threads.md, "An empty thread").
 */
describe("a card's empty thread", () => {
  const wide = { windowWidth: 1728, left: 0, right: 0, railsWidth: 0, panelsWidth: 0 };
  const facts: ViewFacts = {
    layout: wide,
    threads: {},
    closedThreadIds: [],
    cardDrags: {},
    defaultCardSize: "usual",
  };
  const card = crewCard(undefined);
  const drawn = (over: Partial<ViewFacts> = {}, entry = card) => {
    const view = entryView(entry, null, { ...facts, ...over });
    return {
      emptyThread: view.emptyThread === true,
      home: view.home,
      byKey: foldsThread(view),
    };
  };

  it("opens beside the card from its field, and closes again", () => {
    expect(drawn()).toEqual({ emptyThread: true, home: "none", byKey: true });
    expect(drawn({ openedThreadIds: [card.id] })).toEqual({
      emptyThread: true,
      home: "beside",
      byKey: true,
    });
    expect(drawn({ openedThreadIds: [card.id], closedThreadIds: [card.id] })).toEqual({
      emptyThread: true,
      home: "none",
      byKey: true,
    });
  });

  it("has no toggle on a card that has a message, takes no reply or fills a phone", () => {
    expect(drawn({ threads: { [card.id]: [REPLY] } }).emptyThread).toBe(false);
    expect(drawn({}, crewCard(undefined, { replies: false })).emptyThread).toBe(false);
    expect(drawn({ phone: true }).emptyThread).toBe(false);
  });
});
