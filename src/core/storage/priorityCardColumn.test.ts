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
