import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { CardStore } from "../storage/cardStore";
import { openInMemoryDatabase } from "../storage/db";
import { directionNote } from "./direction";

/** INF-1174: a direction is the task's own note, closed by the captain's Got it, with no control. */
const note: Card = {
  id: "two-macs",
  taskId: "move",
  author: "crewmate",
  priority: 50,
  title: "The two Macs, as agreed",
  meta: "crewmate 1",
  body: '<p>Services move first. <a href="https://example.com">The list</a></p><details><summary>Why</summary><p>Order.</p></details>',
  actions: [],
  status: "ready",
  createdAt: 1000,
};

function stored(card: Card, ending: string | null = "close") {
  const store = new CardStore(openInMemoryDatabase());
  store.upsert(card);
  if (ending) store.resolve(card.id, ending);
  return store;
}

describe("directionNote", () => {
  it("accepts the task's own note once the captain's Got it closed it", () => {
    const read = directionNote(stored(note), "move", "two-macs");
    expect(read).toMatchObject({ direction: { cardId: "two-macs", title: note.title } });
  });

  const decision: Card = { ...note, actions: [{ id: "go", label: "Go", variant: "primary" }] };
  it.each([
    ["a note still open", stored(note, null), "move", "is no closed card"],
    ["another task's note", stored(note), "other", "belongs to another task"],
    ["a decision", stored(decision, "go"), "move", "is a decision, not a note"],
    ["a note put away as a repeat", stored(note, "duplicate"), "move", "was not closed by Got it"],
    ["a button", stored({ ...note, body: "<button>Go</button>" }), "move", "holds <button>"],
    ["a form control", stored({ ...note, body: '<input type="radio">' }), "move", "holds <input>"],
    ["a script", stored({ ...note, body: "<script>go()</script>" }), "move", "holds <script>"],
    ["a handler", stored({ ...note, body: '<p onclick="go()">x</p>' }), "move", "the onclick"],
  ])("refuses %s, saying what passes", (_name, store, taskId, why) => {
    const read = directionNote(store, taskId, "two-macs");
    expect(read).toEqual({ refusal: expect.stringContaining(why) });
    expect("refusal" in read && read.refusal).toContain("closed by the captain's Got it");
  });
});
