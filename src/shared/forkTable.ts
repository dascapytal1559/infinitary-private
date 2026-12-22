/**
 * FORK.md's tables read as rows, with nothing Vite alone can load, so plain
 * Node runs it too: Settings lists the rows through `forkFeatures.ts`, which
 * bundles the page, and a build's change log names its changes by them
 * (`fork/change-log.ts`).
 */

export type ForkFeature = {
  /** Its row's id (FORK.md), which a commit's trailer and an open Settings page name it by. */
  id: string;
  name: string;
  /**
   * What it does, or for a superseded one what the fork's own did, as the
   * table words it, without its pointers into the repository.
   */
  summary: string;
  /** Why the fork has it, or for a superseded one what upstream built. */
  why: string;
  area: string;
};

/** A row that changes nothing a person or a crewmate meets, such as the list itself. */
// i18n-exempt: a FORK.md cell, never shown
const NOT_LISTED = "Not listed";

/**
 * FORK.md's heading over the features upstream has since built its own way:
 * Settings keeps them, greyed out under it, after every area, as a record of
 * how far the fork's direction and upstream's overlap.
 */
// i18n-exempt: FORK.md's own heading, which the section shows as written
export const SUPERSEDED = "Superseded by upstream";

/** A pointer to a docs page or a heading, with the section it names: no use outside the repository. */
const POINTER = /\s*\(?\[[^\]]*\]\((?:docs\/|#)[^)]*\)(?:, "[^"]*")?\)?/g;

const LINK = /\[([^\]]*)\]\([^)]*\)/g;

/** The cells of each row of the table under one of FORK.md's headings. */
function tableRows(page: string, heading: string): string[][] {
  const section = page.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
  // A table's first two lines are its header and the rule under it.
  return section
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .slice(2)
    .map((row) =>
      row
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

/** A cell as a sentence: without its pointers, and with the period the table leaves off. */
const sentence = (cell: string) =>
  cell.replace(POINTER, "").replace(LINK, "$1").trim().replace(/[^.]$/, "$&.");

function feature(what: string, does: string, why: string, area: string): ForkFeature {
  // Each row's first cell is the feature's name, then its files in parentheses.
  const name = what.replace(LINK, "$1").split(/ \(|: /)[0] ?? "";
  return { id: rowId(name), name, summary: sentence(does), why: sentence(why), area };
}

function departures(page: string): ForkFeature[] {
  // i18n-exempt: FORK.md's own heading, which finds its table
  return tableRows(page, "Every departure from upstream").map(
    ([what = "", does = "", why = "", area = ""]) => feature(what, does, why, area),
  );
}

/** The departures Settings lists. */
export function listedRows(page: string): ForkFeature[] {
  return departures(page).filter(({ area }) => area !== NOT_LISTED);
}

/** The features upstream has since built its own way, each under `SUPERSEDED`. */
export function supersededRows(page: string): ForkFeature[] {
  return tableRows(page, SUPERSEDED).map(([what = "", did = "", built = ""]) =>
    feature(what, did, built, SUPERSEDED),
  );
}

/** A row's id as a commit names it: `slug()` in fork/ledger.sh is the same rule. */
export function rowId(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The id of every row the page holds, listed in Settings or not. */
export function rowIds(page: string): Set<string> {
  return new Set([...departures(page), ...supersededRows(page)].map(({ id }) => id));
}
