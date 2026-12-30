import { join } from "node:path";
import { DIRECTION_TITLE_MAX } from "@shared/knowledge";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { forkSchema7Collection } from "../../../tests/helpers/forkSchema7Knowledge";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { pickFrom, seededRandom } from "../../../tests/helpers/seededRandom";
import { readDatabaseSnapshot } from "../storage/db";
import { KnowledgeStore } from "../storage/knowledgeStore";
import type { KnowledgeActor } from "./access";
import { renderDirections } from "./directions";
import { KnowledgeService } from "./knowledgeService";

// The approved readable-rule plan (the captain: "a presentable format of our
// rules as well as the technical format"). Two rules hold for every order of
// changes:
// - a rule reads back the title, body and words its last change saved or kept;
// - an agent is served every rule's title and whole body, never the words.

const HARBOR = { id: "repo-harbor", name: "harbor", path: "/projects/harbor" };
const FIRSTMATE: KnowledgeActor = {
  kind: "firstmate",
  origin: "agent",
  canCreate: false,
};
const SEED = 0x2112;
const CASES = 120;
const STEPS = 12;

const WORDS = [
  "release",
  "review",
  "merge",
  "harbor",
  "check",
  "Überprüfung",
  "計画",
  "before",
  "never",
  "“quoted”",
];
const PREFIXES = ["", "- ", "1. ", "**", "| "];
// A rule's own heading, which an untitled rule once lost into its title
// (INF-703).
const RULE_PREFIXES = [...PREFIXES, "# "];

/** The kept form of one revision, worked out from what was asked alone. */
type Kept = {
  title: string | undefined;
  text: string;
  words: string | undefined;
  retired: boolean;
};

function phrase(next: () => number, count: number): string {
  return Array.from({ length: 1 + Math.floor(next() * count) }, () => pickFrom(next, WORDS)).join(
    " ",
  );
}

/** A body shaped as markdown rules are: a few lines, some listed, bold, tabled or headed. */
function body(next: () => number, prefixes = PREFIXES): string {
  const lines = Array.from({ length: 1 + Math.floor(next() * 5) }, () => {
    const prefix = pickFrom(next, prefixes);
    return `${prefix}${phrase(next, 6)}${prefix === "**" ? "**" : ""}`;
  });
  return lines.join(pickFrom(next, ["\n", "\n\n"]));
}

/** A long body reaching the field's own limit, so none is ever cut when served. */
const LONG = `${"release checks pass before the merge. ".repeat(100)}end`;

function open(dir?: string) {
  let clock = 1_797_000_000_000;
  return new KnowledgeService({
    ...(dir ? { dir } : {}),
    projects: {
      get: (id) => (id === HARBOR.id ? HARBOR : undefined),
      list: () => [HARBOR],
    },
    now: () => (clock += 1000),
  });
}

const read = (knowledge: KnowledgeService, id: string) => {
  const found = knowledge.directions.read({ id });
  if (found.state !== "ready") throw new Error(`d:${id} reads ${found.state}`);
  return found.direction;
};

describe("a readable rule across any order of changes", () => {
  it("reads back what the last change saved or kept, and serves title and whole body without the words", () => {
    const next = seededRandom(SEED);
    for (let run = 0; run < CASES; run++) {
      const knowledge = open();
      const expected = new Map<string, Kept>();
      const history = new Map<string, Kept[]>();
      for (let step = 0; step < STEPS; step++) {
        const live = [...expected].filter(([, rule]) => !rule.retired);
        const op =
          live.length === 0
            ? "add"
            : pickFrom(next, ["add", "revise", "revise", "retire"] as const);
        const title =
          next() < 0.5 ? phrase(next, 5).slice(0, DIRECTION_TITLE_MAX).trim() : undefined;
        const words = pickFrom(next, [undefined, null, `VERBATIM ${run}.${step} ${body(next)}`]);
        const text = next() < 0.05 ? LONG : body(next, RULE_PREFIXES);
        let id: string;
        let kept: Kept;
        if (op === "add") {
          id = `rule-${step}`;
          kept = {
            title,
            text: text.trim(),
            words: words?.trim(),
            retired: false,
          };
          knowledge.directions.change({
            op,
            id,
            scope: HARBOR.id,
            text,
            ...(title ? { title } : {}),
            ...(words !== undefined ? { words } : {}),
            reason: "Saved.",
          });
        } else {
          const [chosen, before] = pickFrom(next, live);
          id = chosen;
          if (op === "retire") {
            kept = { ...before, retired: true };
            knowledge.directions.change({ op, id, reason: "Ended." });
          } else {
            kept = {
              title: title ?? before.title,
              text: text.trim(),
              words: words === undefined ? before.words : (words?.trim() ?? undefined),
              retired: false,
            };
            knowledge.directions.change({
              op,
              id,
              text,
              ...(title ? { title } : {}),
              ...(words !== undefined ? { words } : {}),
              reason: "Reworded.",
            });
          }
        }
        expected.set(id, kept);
        history.set(id, [...(history.get(id) ?? []), kept]);
      }
      const label = `seed ${SEED} run ${run}`;
      for (const [id, rule] of expected) {
        const saved = read(knowledge, id);
        expect(
          {
            title: saved.title,
            text: saved.text,
            words: saved.words,
            retired: !!saved.retired,
          },
          `${label} d:${id}`,
        ).toEqual(rule);
        // Newest first, as the history is read.
        expect(
          saved.history.map((entry) => ({
            title: entry.title,
            text: entry.text,
            words: entry.words,
          })),
          `${label} d:${id} history`,
        ).toEqual(
          [...(history.get(id) ?? [])]
            .reverse()
            .map(({ title, text, words }) => ({ title, text, words })),
        );
      }
      const served = renderDirections(knowledge.directions.standing(FIRSTMATE)) ?? "";
      expect(served, label).not.toContain("VERBATIM");
      const lines = served
        .split("\n")
        .slice(1)
        // An empty set is served as a sentence, not a line per rule.
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line) as { id: string; title?: string; text: string });
      expect(
        Object.fromEntries(lines.map(({ id, title, text }) => [id, { title, text }])),
        label,
      ).toEqual(
        Object.fromEntries(
          [...expected]
            .filter(([, rule]) => !rule.retired)
            .map(([id, rule]) => [`d:${id}`, { title: rule.title, text: rule.text }]),
        ),
      );
      knowledge.close();
    }
  });

  it("keeps every rule saved before titles, each with its wording and no title", () => {
    const next = seededRandom(SEED + 1);
    const dir = scratchDir("readable-migration");
    const before = open(dir);
    const texts = new Map<string, string>();
    for (let index = 0; index < 200; index++) {
      const id = `old-${index}`;
      const text = body(next).trim();
      texts.set(id, text);
      before.directions.change({
        op: "add",
        id,
        scope: HARBOR.id,
        text,
        reason: "Saved.",
      });
    }
    before.close();
    // The file as upstream saves it: the same schema, without the fork's words table.
    const db = new Database(join(dir, "knowledge.db"));
    db.exec("DROP TABLE direction_words");
    db.close();

    const after = open(dir);
    const carried = after.directions.standing(FIRSTMATE);
    expect(Object.fromEntries(carried.map((row) => [row.id, row.text]))).toEqual(
      Object.fromEntries(texts),
    );
    expect(carried.filter((row) => row.title !== undefined)).toEqual([]);
    expect(read(after, "old-7").history).toEqual([
      expect.objectContaining({ revision: 1, text: texts.get("old-7") }),
    ]);
    after.close();
  });

  // INF-703: upstream saves a rule's text as written, so one opening with a
  // heading read as titled once the fork kept titles as first lines.
  it("keeps the heading an upstream rule's text opens with, as its wording and no title", () => {
    const dir = scratchDir("readable-upstream-heading");
    KnowledgeStore.open(dir).close();
    const text = "# Release checklist\n- run the checks\n- tag the build";
    const revised = "# Release checklist\n\nRun the checks, then tag the build.";
    // The file as upstream saves it: no words table, and each text as written.
    const db = new Database(join(dir, "knowledge.db"));
    db.exec("DROP TABLE direction_words");
    db.prepare("INSERT INTO directions VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      "release",
      HARBOR.id,
      revised,
      "captain-turn",
      2,
      0,
      1_797_000_001_000,
      1_797_000_002_000,
    );
    const history = db.prepare("INSERT INTO direction_history VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    history.run(
      "release",
      1,
      text,
      "captain-turn",
      HARBOR.id,
      "publish",
      "Saved.",
      1_797_000_001_000,
    );
    history.run(
      "release",
      2,
      revised,
      "captain-turn",
      HARBOR.id,
      "revise",
      "Reworded.",
      1_797_000_002_000,
    );
    db.close();

    for (let start = 1; start <= 2; start++) {
      const after = open(dir);
      const release = read(after, "release");
      expect(
        {
          title: release.title,
          text: release.text,
          history: release.history.map((entry) => ({ title: entry.title, text: entry.text })),
        },
        `start ${start}`,
      ).toEqual({
        title: undefined,
        text: revised,
        history: [
          { title: undefined, text: revised },
          { title: undefined, text },
        ],
      });
      after.close();
    }
  });

  // Row 52 of the design pass, as the captain picked it: "Nothing on screen
  // changes; saved data moves once."
  it("moves a collection the fork saved at its own schema 7 once, reading every rule as before", () => {
    const dir = scratchDir("readable-fork-7");
    forkSchema7Collection(dir);
    const savedTexts = () =>
      readDatabaseSnapshot(join(dir, "knowledge.db"), (db) => ({
        versions: (
          db.prepare("SELECT version FROM schema_migrations ORDER BY version").all() as {
            version: number;
          }[]
        ).map((row) => row.version),
        columns: (
          db.prepare("SELECT name FROM pragma_table_info('directions')").all() as {
            name: string;
          }[]
        ).map((row) => row.name),
        texts: db
          .prepare("SELECT id, revision, text FROM direction_history ORDER BY id, revision")
          .all(),
      }));

    const moved = open(dir);
    const fridays = read(moved, "fridays");
    expect({
      title: fridays.title,
      text: fridays.text,
      words: fridays.words,
      heard: fridays.heard,
    }).toEqual({
      title: "Ship nothing on Fridays or weekends",
      text: "## Why\nNobody is around to watch it.\n\n| Day | Ships |\n| --- | --- |\n| Fri | no |",
      words: "no merges on friday please",
      heard: { from: "card", card: "card-x", title: "Weekends too?" },
    });
    expect(
      fridays.history.map(({ revision, title, text, words }) => ({ revision, title, text, words })),
    ).toEqual([
      {
        revision: 2,
        title: "Ship nothing on Fridays or weekends",
        text: "## Why\nNobody is around to watch it.\n\n| Day | Ships |\n| --- | --- |\n| Fri | no |",
        words: "no merges on friday please",
      },
      {
        revision: 1,
        title: "Ship nothing on Fridays",
        text: "## Why\nNobody is around to watch it.\n\n## Except\n- a fix for something already broken\n- a change you approve by name",
        words: "no merges on friday please",
      },
    ]);
    const squash = read(moved, "squash");
    expect({ title: squash.title, text: squash.text, words: squash.words }).toEqual({
      title: undefined,
      text: "Squash-merge every pull request.\nKeep the subject short.",
      words: undefined,
    });
    // INF-703: an untitled rule's own heading stays its wording.
    const checklist = read(moved, "checklist");
    expect({
      title: checklist.title,
      text: checklist.text,
      history: checklist.history.map(({ title, text }) => ({ title, text })),
    }).toEqual({
      title: undefined,
      text: "# Release checklist\n- run the checks\n- tag the build",
      history: [
        { title: undefined, text: "# Release checklist\n- run the checks\n- tag the build" },
      ],
    });
    const quiet = read(moved, "quiet");
    expect({ title: quiet.title, words: quiet.words, until: quiet.until?.key }).toEqual({
      title: "Quiet team channel",
      words: undefined,
      until: "INF-1",
    });
    expect(quiet.history.map(({ revision, words }) => ({ revision, words }))).toEqual([
      { revision: 2, words: undefined },
      { revision: 1, words: "don't spam the channel" },
    ]);
    const gone = read(moved, "gone");
    expect({ retired: gone.retired, title: gone.title, words: gone.words }).toEqual({
      retired: true,
      title: "Old rule",
      words: "say it",
    });
    moved.close();

    const once = savedTexts();
    expect(once.versions).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(once.columns).not.toContain("title");
    expect(once.columns).not.toContain("words");
    // A second start finds nothing left to move.
    open(dir).close();
    expect(savedTexts()).toEqual(once);
  });
});
