import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { appPathsFor } from "../../src/core/paths";

/** One guess as the program that guesses writes it (docs/card-authoring.md, "The advocate's mark"). */
export type WrittenMark = {
  card_id: string;
  offer_id: string;
  percent: number;
  not_sure: boolean;
  fields: { field: string; value: string }[];
  action?: string;
};

/**
 * The marks file, replaced whole by a rename as the program that guesses replaces it; `text`
 * stands in for a file that is not in its shape.
 * @journey-area src/core/advocate/
 */
export function writeMarks(userDataDir: string, marks: WrittenMark[] | { text: string }): void {
  const file = appPathsFor(userDataDir).advocateMarksFile;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    `${file}.part`,
    Array.isArray(marks) ? JSON.stringify({ version: 1, marks }) : marks.text,
  );
  renameSync(`${file}.part`, file);
}
