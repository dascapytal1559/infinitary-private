import { join } from "node:path";
import { DIRECTION_TITLE_MAX } from "@shared/knowledge";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { pickFrom, seededRandom } from "../../../tests/helpers/seededRandom";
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

/** A body shaped as markdown rules are: a few lines, some listed, bold or tabled. */
function body(next: () => number): string {
  const lines = Array.from({ length: 1 + Math.floor(next() * 5) }, () => {
    const prefix = pickFrom(next, PREFIXES);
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
        const text = next() < 0.05 ? LONG : body(next);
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
            words: entry.words,
          })),
          `${label} d:${id} history`,
        ).toEqual(
          [...(history.get(id) ?? [])].reverse().map(({ title, words }) => ({ title, words })),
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
    // The file as the schema before readable rules left it.
    const db = new Database(join(dir, "knowledge.db"));
    for (const table of ["directions", "direction_history"])
      for (const column of ["title", "words"])
        db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
    db.prepare(
      "DELETE FROM schema_migrations WHERE version = (SELECT MAX(version) FROM schema_migrations)",
    ).run();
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
});
