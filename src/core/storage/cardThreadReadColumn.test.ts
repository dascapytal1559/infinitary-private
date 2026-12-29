import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CardStore } from "./cardStore";
import { openDatabase } from "./db";

// The approved plan for the phone card's thread icon: a dot marks lines the captain has not read,
// and "threads existing at the update count as read", so an old conversation never lights it.
it("counts every thread saved before the read mark as read once, and a later line as new", () => {
  const dir = scratchDir("infinitary-thread-read-");
  const older = openDatabase(dir);
  older.exec("ALTER TABLE cards DROP COLUMN thread_read_through");
  older.exec(`INSERT INTO cards (id, task_id, kind, author, priority, title, meta, body, actions_json, status, created_at)
    VALUES ('card-meter', NULL, 'card', 'firstmate', 30, 'The meter reads in watts', '', '<p>It does.</p>', '[]', 'ready', 1),
           ('card-footer', NULL, 'card', 'firstmate', 30, 'The footer is ready', '', '<p>It is.</p>', '[]', 'ready', 2);
    INSERT INTO card_messages (id, card_id, who, text, at)
    VALUES (4, 'card-meter', 'captain', 'Why not kilowatts?', 3),
           (5, 'card-meter', 'firstmate', 'The panel is small.', 4)`);
  older.close();

  const upgraded = openDatabase(dir);
  const store = new CardStore(upgraded);
  expect(store.threadReadThrough("card-meter")).toBe(5);
  expect(store.threadReadThrough("card-footer")).toBe(0);
  const later = store.appendMessage({
    cardId: "card-meter",
    who: "firstmate",
    text: "Watts fit it.",
  });
  expect(later.id).toBeGreaterThan(5);
  upgraded.close();

  const restarted = openDatabase(dir);
  expect(new CardStore(restarted).threadReadThrough("card-meter")).toBe(5);
  restarted.close();
});
