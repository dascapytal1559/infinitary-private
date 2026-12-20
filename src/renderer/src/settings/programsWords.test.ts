import { programsReadingSchema } from "@shared/programs";
import { describe, expect, it } from "vitest";
import printed from "../../../../tests/fixtures/programs-reading.json";
import { ageWords, programsShown } from "./programsWords";

/**
 * The captain's approved plan for Settings → Programs: "to look at first, then
 * each computer", a filter field, and how old the last reading is. The reading
 * is the installed list's own (src/core/programs/programsList.integration.test.ts).
 */
const reading = programsReadingSchema.parse(printed);
const names = (filter: string) => {
  const { unread, look, groups } = programsShown(reading, filter);
  return {
    unread: unread.map((computer) => computer.name),
    look: look.map((program) => program.name),
    groups: groups.map((group) => [group.name, group.programs.length]),
  };
};

describe("the list as the section draws it", () => {
  it("puts what there is to look at first and every other program once under its computer", () => {
    expect(names("")).toEqual({
      unread: ["Media box"],
      look: ["Screen recordings to the NAS", "Jellyfin"],
      groups: [
        ["Studio", 7],
        ["NAS", 3],
        ["Media box", 2],
        ["Public server", 2],
      ],
    });
  });

  it("keeps the programs that hold every word of the filter, in any case and any part of it", () => {
    // A schedule, a command and a computer are each looked for, not the name alone.
    expect(names("nas NIGHTLY")).toEqual({ unread: [], look: [], groups: [["NAS", 1]] });
    expect(names("nas grafana").groups).toEqual([["NAS", 1]]);
    expect(names("jelly")).toEqual({ unread: [], look: ["Jellyfin"], groups: [] });
    expect(names("no such program")).toEqual({ unread: [], look: [], groups: [] });
  });
});

it("says an age in the largest unit that is whole", () => {
  const now = Date.UTC(2026, 11, 21, 12, 0);
  const minutes = (count: number) => ageWords(now - count * 60_000, now);
  expect(minutes(0.5)).toBe("just now");
  expect(minutes(59)).toBe("59 min ago");
  expect(minutes(3 * 60 + 20)).toBe("3 hr ago");
  expect(minutes(26 * 60)).toBe("1 day ago");
});
