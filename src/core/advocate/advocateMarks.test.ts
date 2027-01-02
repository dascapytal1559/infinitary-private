import type { EventEmitter } from "node:events";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type AdvocateGuessView, advocateMarkFor } from "@shared/advocateGuess";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { AdvocateGuess } from "./advocateGuess";

/** Each folder watch the marks start, so a test can end one with an error. */
const watches = vi.hoisted(() => [] as EventEmitter[]);
vi.mock("../folderWatch", async (original) => {
  const real = await original<typeof import("../folderWatch")>();
  return {
    ...real,
    watchFolder: (...args: Parameters<typeof real.watchFolder>) => {
      const watcher = real.watchFolder(...args);
      watches.push(watcher as unknown as EventEmitter);
      return watcher;
    },
  };
});

/**
 * The person's asks for the advocate's mark (docs/card-authoring.md, "The advocate's mark"): one
 * switch, off by default, whose off removes every mark at once; a mark only for the exact card
 * version it was made for; and nothing from a missing or malformed file.
 */

const CARD = "engine-measuring-day";
const FIRST = "of_3k9d2m";
const REVISED = "of_7q1x8b";

/** The file as the program that guesses writes it. */
const MARKS = {
  version: 1,
  marks: [
    {
      card_id: CARD,
      offer_id: FIRST,
      percent: 86,
      not_sure: false,
      fields: [{ field: "measure", value: "yes" }],
    },
    {
      card_id: "merge-footer-fix",
      offer_id: "of_5t0c4w",
      percent: 52,
      not_sure: true,
      fields: [],
      action: "merge",
    },
  ],
};

const open: AdvocateGuess[] = [];
afterEach(() => {
  for (const guess of open.splice(0)) guess.dispose();
});

function home() {
  const file = join(scratchDir("advocate-marks"), "advocate", "marks.json");
  const db = openDatabase(scratchDir("advocate-settings"));
  const settings = new SettingsStore(db);
  const pushes: AdvocateGuessView[] = [];
  const guess = new AdvocateGuess({
    file,
    settings,
    changed: (view) => pushes.push(view),
    watchRetryMs: 50,
  });
  open.push(guess);
  /** The saved switch as the program that guesses reads it, straight from its row. */
  const row = () => db.prepare("SELECT value FROM settings WHERE key = 'advocate-guess'").get();
  return { file, row, pushes, guess };
}

/** Replaces the file whole, by a rename. */
function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.part`, text);
  renameSync(`${file}.part`, file);
}

describe("the advocate's marks", () => {
  it("are off until the switch is turned on, and off drops every one at once", async () => {
    const { file, row, pushes, guess } = home();
    write(file, JSON.stringify(MARKS));
    expect(await guess.view()).toEqual({ on: false, marks: [] });

    const on = await guess.set(true);
    expect(on.marks.map((mark) => mark.cardId)).toEqual([CARD, "merge-footer-fix"]);
    expect(row()).toEqual({ value: "true" });

    expect(await guess.set(false)).toEqual({ on: false, marks: [] });
    expect(pushes.at(-1)).toEqual({ on: false, marks: [] });
    expect(row()).toBeUndefined();
  });

  it("stand only for the exact version of the card they were made for", async () => {
    const { file, guess } = home();
    write(file, JSON.stringify(MARKS));
    const view = await guess.set(true);
    expect(advocateMarkFor(view, CARD, FIRST)).toEqual({
      cardId: CARD,
      offerId: FIRST,
      percent: 86,
      notSure: false,
      fields: [{ field: "measure", value: "yes" }],
    });
    expect(advocateMarkFor(view, CARD, REVISED)).toBeUndefined();
    expect(advocateMarkFor(view, CARD, undefined)).toBeUndefined();
    expect(advocateMarkFor(view, "merge-footer-fix", FIRST)).toBeUndefined();
  });

  it.each([
    ["a missing file", null],
    ["words that are not JSON", "{"],
    ["a later version of the file", JSON.stringify({ ...MARKS, version: 2 })],
    [
      "one entry with a percent past 100",
      JSON.stringify({ version: 1, marks: [...MARKS.marks, { ...MARKS.marks[0], percent: 140 }] }),
    ],
    ["a file past its size", JSON.stringify({ ...MARKS, padding: "x".repeat(1_000_001) })],
  ])("are none from %s", async (_what, text) => {
    const { file, guess } = home();
    if (text !== null) write(file, text);
    expect(await guess.set(true)).toEqual({ on: true, marks: [] });
  });

  it("reach every window when the file changes while the switch is on", async () => {
    const { file, pushes, guess } = home();
    await guess.set(true);
    write(file, JSON.stringify(MARKS));
    await vi.waitFor(() => expect(pushes.at(-1)?.marks).toHaveLength(2), { timeout: 10_000 });
  });

  it("reach every window again after the folder's watch ends with an error", async () => {
    const { file, pushes, guess } = home();
    await guess.set(true);
    watches.at(-1)?.emit("error", new Error("The watch ended"));
    write(file, JSON.stringify(MARKS));
    await vi.waitFor(() => expect(pushes.at(-1)?.marks).toHaveLength(2), { timeout: 10_000 });
  });

  it("reach every window once when windows' own reads overlap, and each window that asked", async () => {
    const { file, pushes, guess } = home();
    await guess.set(true);
    write(file, JSON.stringify(MARKS));
    // The second read begins before the first ends, as the folder's watch can begin one too.
    const views = await Promise.all([guess.view(), guess.view()]);
    expect(views.map((view) => view.marks.length)).toEqual([2, 2]);
    expect(pushes.map((view) => view.marks.length)).toEqual([0, 2]);
  });
});
