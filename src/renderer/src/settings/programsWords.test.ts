import { programsReadingSchema } from "@shared/programs";
import { describe, expect, it } from "vitest";
import printed from "../../../../tests/fixtures/programs-reading.json";
import {
  ageWords,
  nextToRun,
  programState,
  programsShown,
  reasonFittings,
  scheduleFittings,
} from "./programsWords";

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

/**
 * INF-489's final rows: the second line is the reason on a program to look at,
 * otherwise the schedule, led by the state when that is Running or Not
 * running; one that is too long gives its first part and "and more", then its
 * first part.
 */
describe("a row's second line", () => {
  const program = (name: string) => {
    const found = reading.programs.find((one) => one.name === name);
    if (!found) throw new Error(`The reading has no ${name}`);
    return found;
  };
  const lines = (name: string) => scheduleFittings(program(name));

  it("leads the schedule with the state only when it is Running, Not running or last seen", () => {
    expect(lines("Tailnet home page")).toEqual(["Running\u2003always on"]);
    expect(lines("Chrome updater")).toEqual(["Not running\u2003every hour"]);
    expect(lines("Media box Syncthing")).toEqual([
      expect.stringMatching(/^Last seen .+\u2003always on$/),
    ]);
    expect(lines("QNAP advisories")).toEqual(["Every hour"]);
    // A home from before the list's state was passed on names none.
    const { running: _, ...older } = program("Tailnet home page");
    expect(scheduleFittings(older)).toEqual(["Always on"]);
  });

  it("offers the whole line, then its first part and more, then its first part", () => {
    expect(lines("Public server updates")).toEqual([
      "Daily 06:00 and 18:00; daily 06:00; daily 04:30",
      "Daily 06:00 and 18:00 and more",
      "Daily 06:00 and 18:00",
    ]);
    expect(lines("Docker's root helpers").slice(1)).toEqual([
      "Not running\u2003always on and more",
      "Not running\u2003always on",
    ]);
  });

  it("shortens several reasons by whole reasons", () => {
    const jellyfin = program("Jellyfin");
    expect(reasonFittings(jellyfin)).toEqual(["Its container says it is unhealthy"]);
    const both = { ...jellyfin, problems: [...jellyfin.problems, "its last run failed, twice"] };
    expect(reasonFittings(both)).toEqual([
      "Its container says it is unhealthy\u2003Its last run failed, twice",
      "Its container says it is unhealthy and more",
      "Its container says it is unhealthy",
    ]);
  });

  it("tells on its own page what a program at rest waits for", () => {
    expect(programState(program("QNAP advisories"))).toBe("Waiting for its next run");
    expect(programState({ ...program("Chrome updater"), kind: "event" })).toBe(
      "Waiting for its event",
    );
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

/** The same rows: "The next run shows in the open entry and overview", soonest first. */
it("lists what runs next, soonest first, five at most, and passes over what is due already", () => {
  const next = nextToRun(reading, reading.read_at * 1000);
  expect(next.map(({ program }) => program.name)).toEqual([
    "Public server firewall",
    "Mac disk tidy",
    "Screen recordings to the NAS",
    "QNAP advisories",
    "Public server updates",
  ]);
  const second = next[1]?.program.next_run ?? 0;
  expect(nextToRun(reading, second * 1000)[0]?.program.name).toBe("Screen recordings to the NAS");
  expect(next[0]?.line).toMatch(/^\d+:\d\d.*\u2003every minute$/);
});
