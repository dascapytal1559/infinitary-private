import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CardStore } from "./cardStore";
import { openDatabase } from "./db";

// Kun's design pass, row 31, as the captain chose it: a priority card is its
// own yes or no, and a card an earlier build of this fork saved keeps its place.

/** The first mate's priority note as an earlier build saved it: at 1,000,000, with no column. */
const earlier: Card = {
  id: "card-fm-engine",
  author: "firstmate",
  priority: 1_000_000,
  title: "Engine down",
  meta: "firstmate",
  body: "<p>The engine stopped; it needs you within minutes.</p>",
  actions: [],
  status: "ready",
  createdAt: 1_798_026_000_000,
  holdsPlace: true,
};

// The captain's alert policy names four levels: an author's Urgent or High mark is kept with the card, in the
// Disaster mark's column.
describe("a card's mark", () => {
  it("comes back from the record as it was saved, each mark alone", () => {
    const dir = scratchDir("infinitary-card-marks-");
    const db = openDatabase(dir);
    const { holdsPlace: _held, ...plain } = { ...earlier, priority: 15 };
    const saved = new CardStore(db);
    saved.upsert({ ...plain, id: "card-disaster", priorityCard: true });
    saved.upsert({ ...plain, id: "card-high", frontCard: true });
    saved.upsert({ ...plain, id: "card-urgent", highCard: true });
    saved.upsert({ ...plain, id: "card-plain" });
    // An older build reads 1 as its top mark, 2 as its second and any other number as no mark
    // (docs/saved-data/high-card.md), so each mark keeps its number and High takes a new one.
    expect(db.prepare("SELECT id, priority_card AS mark FROM cards ORDER BY id").all()).toEqual([
      { id: "card-disaster", mark: 1 },
      { id: "card-high", mark: 3 },
      { id: "card-plain", mark: null },
      { id: "card-urgent", mark: 2 },
    ]);
    db.close();
    const reopened = openDatabase(dir);
    try {
      const store = new CardStore(reopened);
      const marks = ["card-disaster", "card-urgent", "card-high", "card-plain"].map((id) => {
        const card = store.get(id);
        return [card?.priorityCard, card?.highCard, card?.frontCard];
      });
      expect(marks).toEqual([
        [true, undefined, undefined],
        [undefined, true, undefined],
        [undefined, undefined, true],
        [undefined, undefined, undefined],
      ]);
    } finally {
      reopened.close();
    }
  });
});

describe("a priority card saved by an earlier build", () => {
  it("moves to its own mark at the first mate's ordinary number", () => {
    const dir = scratchDir("infinitary-priority-card-");
    const older = openDatabase(dir);
    new CardStore(older).upsert(earlier);
    new CardStore(older).upsert({
      ...earlier,
      id: "card-fm-ask",
      title: "Restart it?",
      actions: [{ id: "go", label: "Restart", default: true }],
    });
    older.exec("ALTER TABLE cards DROP COLUMN priority_card");
    older.close();

    const upgraded = openDatabase(dir);
    try {
      const store = new CardStore(upgraded);
      expect(store.get("card-fm-engine")).toMatchObject({
        priority: 15,
        priorityCard: true,
        holdsPlace: true,
      });
      expect(store.get("card-fm-ask")).toMatchObject({ priority: 30, priorityCard: true });
    } finally {
      upgraded.close();
    }
  });
});
