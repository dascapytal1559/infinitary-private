/**
 * An earlier build of this fork listed the changes that merged on their own on
 * one host note, `card-landed-…`, and drew each change's own note only there.
 * The ask that took that card out also asks that one still open when the new
 * version installs stays readable and closable
 * (docs/saved-data-compatibility.md, "A combined card of merged changes").
 */
import type { Card } from "@shared/cards";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { seedTask } from "../tasks/seedTask";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const LOW = { level: "low", why: "One file in the meter" } as const;
const RISK: Card["risk"] = {
  declared: {
    blast: LOW,
    behavior: LOW,
    undo: LOW,
    evidence: LOW,
    sensitivity: LOW,
    novelty: LOW,
    deps: LOW,
  },
};

it("a combined card saved open still shows its lines, and its Got it closes it and leaves each change's note", () => {
  const { tasks, make } = setup();
  seedTask(tasks, { id: "t1", title: "The meter reads on time", status: "idle" });
  const before = make();
  const note = before.emitCrewmateCard(
    "t1",
    {
      title: "The meter reads on time",
      body: "<p>The meter showed yesterday's reading.</p>",
      actions: [],
      risk: RISK,
    },
    "m",
  );
  before.closeOut({ kind: "crewmate", taskId: "t1" }, "report");
  // Taken from the earlier build's own card for this change, its style block and risk drawing cut short.
  const body = [
    "<style>.inf-landed-lines{list-style:none;margin:0;padding:0}details.inf-landed-line>summary{cursor:pointer}</style>",
    '<p class="inf-muted">Press a change to read its story.</p>',
    '<p class="inf-landed-head" data-landed-asked>You asked for · 1</p>',
    `<ul class="inf-landed-lines"><li data-landed-line="${note}"><details class="inf-landed-line"><summary>`,
    '<span class="inf-landed-key">MET-12</span><span class="inf-landed-title">The meter reads on time</span>',
    '<span class="inf-landed-at">1:05 AM</span></summary><div class="inf-landed-story">',
    "<p>The meter showed yesterday's reading.</p></div></details></li></ul>",
  ].join("");
  const combined = "card-landed-mjj1x7ko";
  before.put({
    id: combined,
    author: "host",
    priority: 10,
    title: "1 change merged on its own at 1:05 AM",
    meta: "Merged changes",
    answeredBy: "firstmate",
    body,
    actions: [],
    status: "ready",
    createdAt: Date.UTC(2026, 11, 23, 14, 5),
  });
  before.dispose();

  const after = make();
  const drawn = () => after.ended.stack().map((card) => card.id);
  expect(drawn().sort()).toEqual([note, combined].sort());
  const open = after.snapshot().find((card) => card.id === combined) as Card;
  expect(open.body).toBe(body);

  expect(after.pressNote(open)).toBe("got-it");
  expect(drawn()).toEqual([note]);
  after.dispose();

  expect(
    make()
      .ended.stack()
      .map((card) => card.id),
  ).toEqual([note]);
});
