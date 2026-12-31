import { type ProgramsReading, programsReadingSchema } from "@shared/programs";
import { describe, expect, it } from "vitest";
import printed from "../../../../tests/fixtures/programs-reading.json";
import { programPage, programsPage } from "./phoneForkPages";

/**
 * INF-489's approved plan, part iphone-programs: a Find field, To look at,
 * then one group per computer with its count; a row opens one page; the page
 * says when a computer cannot be read, when nothing is listed and when the
 * computer is out of reach. Its captain on rows: "same as programs, we dont
 * need right-aligned label", so a row is a mark, a name and one line.
 * The reading is the installed list's own (src/core/programs/programsList.integration.test.ts).
 */
const reading = programsReadingSchema.parse(printed);
const READ_AT = reading.read_at * 1000;

const page = (
  change: Partial<Parameters<typeof programsPage>[0]> = {},
  list: Partial<ProgramsReading> | null = {},
) =>
  programsPage({
    view: {
      installed: true,
      reading: list && { ...reading, ...list },
      failedAt: null,
    },
    find: "",
    home: "Studio",
    now: READ_AT + 5 * 60_000,
    reading: false,
    away: false,
    askFailedAt: null,
    ...change,
  });
const program = (id: string) =>
  programPage({ view: { installed: true, reading, failedAt: null }, id }).program;

describe("the phone's Programs page", () => {
  it("puts what there is to look at first, a computer that cannot be read among it, then each computer", () => {
    const { summary, find, groups, empty } = page();
    expect(summary).toBe("16\u20033 to look at");
    expect(find).toBe("Find in 16 programs");
    expect(empty).toBeUndefined();
    expect(groups.map(({ label, count, rows }) => [label, count, rows.length])).toEqual([
      ["To look at", "3", 3],
      ["Studio", "7", 7],
      ["NAS", "3", 3],
      ["Media box", "2", 2],
      ["Public server", "2", 2],
    ]);
    const [box, ...look] = groups[0]?.rows ?? [];
    expect(box).toMatchObject({ id: "computer:media-box", name: "Media box", mark: "warn" });
    expect(box?.lines).toEqual([
      "Couldn't be read in full: ssh: connect to host media-box port 22: Operation timed out",
      "Couldn't be read in full",
    ]);
    expect(look.map(({ name, mark, lines }) => [name, mark, lines])).toEqual([
      ["Screen recordings to the NAS", "warn", ["Overdue: its last run was 11 days ago"]],
      ["Jellyfin", "warn", ["Its container says it is unhealthy"]],
    ]);
    const marks = Object.fromEntries(
      groups.flatMap((group) => group.rows.map((row) => [row.name, row.mark])),
    );
    expect(marks).toMatchObject({ Syncthing: "ok", "QNAP advisories": "ring" });
    // What a list cannot read on a computer it did read stands under that computer's programs.
    expect(groups.find((group) => group.label === "Studio")?.note).toMatch(
      /^This list does not cover the apps macOS opens at login/,
    );
  });

  it("keeps the count of what is listed while Find narrows the rows, and says when nothing matches", () => {
    const found = page({ find: "syncthing" });
    expect(found.find).toBe("Find in 16 programs");
    expect(found.groups.map(({ label, count }) => [label, count])).toEqual([
      ["NAS", "1"],
      ["Media box", "1"],
    ]);
    expect(page({ find: "no such program" })).toMatchObject({
      groups: [],
      empty: "No programs match.",
    });
  });

  it("says that nothing is listed, and that nothing was read yet", () => {
    const none = { programs: [], groups: [], computers: [], count: 0, to_look_at: 0 };
    expect(page({}, none)).toMatchObject({
      summary: "0\u2003nothing to look at",
      groups: [],
      empty: "No programs are listed.",
    });
    expect(page({ reading: true }, null)).toMatchObject({
      summary: "Not read yet",
      status: "Reading…",
      find: null,
      groups: [],
    });
  });

  it("says how old the reading is beside a read on its way, one that failed and a computer out of reach", () => {
    const AGE = "Last read 5 min ago.";
    expect(page().status).toBe(AGE);
    expect(page({ reading: true }).status).toBe(`Reading… ${AGE}`);
    expect(page({ askFailedAt: READ_AT + 60_000 }).status).toMatch(
      new RegExp(`^Couldn't read the list at .+ ${AGE}$`),
    );
    expect(page({ away: true, reading: true }).status).toBe(`Studio is out of reach\u2003${AGE}`);
  });
});

describe("one program's page", () => {
  it("says its state, its schedule and its computer, then only the facts the list has", () => {
    const updates = program("timer:apt-daily@vps");
    expect(updates).toMatchObject({
      title: "Public server updates",
      mark: "ring",
      state:
        "Waiting for its next run\u2003daily 06:00 and 18:00; daily 06:00; daily 04:30\u2003Public server",
      reasons: [],
      ask: { label: "Ask about this", draft: "About “Public server updates”: " },
    });
    const parts = updates?.facts.find((fact) => fact.term === "Parts");
    expect(parts?.lines).toHaveLength(3);
    const terms = (id: string) => program(id)?.facts.map((fact) => fact.term);
    // It never ran and has no next run, so neither is a fact with nothing beside it.
    expect(terms("docker:syncthing@nas")).toEqual([
      "What it is for",
      "What runs",
      "Last result",
      "Log",
      "To stop or remove it",
    ]);
  });

  it("gives a computer that cannot be read a page of its own, and a program gone from the list none", () => {
    expect(program("computer:media-box")).toMatchObject({
      title: "Media box",
      mark: "warn",
      reasons: [
        "Couldn't be read in full: ssh: connect to host media-box port 22: Operation timed out",
      ],
      facts: [],
    });
    expect(program("computer:nas")).toBeNull();
    expect(program("launchd:gone@studio")).toBeNull();
  });
});
