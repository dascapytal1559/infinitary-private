import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { createCallWordsTable } from "../storage/callWordsTable";
import { type CallTurnEvent, CallTurns, QUIET_TURN_MS } from "./callTurns";
import { CallWords } from "./callWords";

/**
 * The approved Hold design: a long pause must not separate the words on either
 * side, and hanging up keeps the words in Conversation without submitting them.
 * The detector times are from the recording used in the held-turn check.
 */
const prefix: CallTurnEvent[] = [
  { at: 200, kind: "speech", on: true },
  {
    at: 1_000,
    kind: "heard",
    item: "colors",
    text: "My first color is blue, um, and",
    interim: true,
  },
  { at: 1_100, kind: "hold", on: true },
  { at: 1_200, kind: "speech", on: false },
];

describe("a pause while thinking", () => {
  it("suspends the quiet deadline without pretending the microphone still hears speech", () => {
    const turns = new CallTurns("call.");
    for (const event of prefix) turns.step(event);
    expect(turns.deadline).toBeUndefined();
    turns.step({ at: 21_100, kind: "tick" });
    expect(turns.all[0]?.hearing).toBe(false);
    expect(turns.all[0]?.closed).toBeUndefined();
    turns.step({ at: 21_100, kind: "hold", on: false });
    expect(turns.deadline).toBe(21_100 + QUIET_TURN_MS);
    turns.step({ at: 21_300, kind: "speech", on: true });
    turns.step({ at: 22_200, kind: "speech", on: false });
    turns.step({ at: 23_200, kind: "taken", item: "colors" });
    const whole = "My first color is blue, um, and my second color is yellow.";
    turns.step({ at: 23_220, kind: "heard", item: "colors", text: whole });
    expect(turns.all).toHaveLength(1);
    expect(turns.all[0]?.words.map((word) => word.text)).toEqual([whole]);
  });

  it("settles the unfinished words on hangup without marking them sent", () => {
    const db = new Database(":memory:");
    try {
      createCallWordsTable(db);
      const words = new CallWords(db, () => {});
      const recording = words.record("colors", Date.now());
      const turns = new CallTurns("call.");
      const send = (event: CallTurnEvent) => {
        const changed = turns.step(event);
        recording.take(
          event,
          turns,
          changed.map((turn) => turn.key),
        );
      };
      for (const event of prefix) send(event);
      send({ at: 32_000, kind: "tick" });
      send({ at: 32_100, kind: "end" });
      recording.close(32_100);
      expect(turns.all[0]?.closed).toBe("ended");
      expect(turns.all[0]?.words[0]?.sent).toBe(false);
      expect(words.words("colors").map((piece) => piece.text)).toEqual([
        "My first color is blue, um, and",
      ]);
    } finally {
      db.close();
    }
  });
});
