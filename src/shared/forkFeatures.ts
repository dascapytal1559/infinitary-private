// The frames project compiles src/shared with no types, so the `?raw` import names Vite's here.
/// <reference types="vite/client" />
/**
 * The fork's departures from upstream, and those upstream has since built its
 * own way, read from FORK.md's tables as the app is built, so Settings lists
 * what this build holds and nothing keeps a second copy (FORK.md, "Every
 * departure from upstream" and "Superseded by upstream"). Shared by the
 * desktop's list and the computer's answer to a phone.
 */
import forkPage from "../../FORK.md?raw";

export type ForkFeature = {
  name: string;
  /**
   * What it does, or for a superseded one what the fork's own did, as the
   * table words it, without its pointers into the repository.
   */
  summary: string;
  area: string;
};

/** The areas in the order Settings shows them; FORK.md gives each row one. */
// i18n-exempt: matched against FORK.md's own cells, which the section shows as written
export const FORK_AREAS = [
  "Settings",
  "Home page",
  "Cards",
  "Updates and builds",
  "Checks and tooling",
] as const;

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

function feature(what: string, does: string, area: string): ForkFeature {
  return {
    // Each row's first cell is the feature's name, then its files in parentheses.
    name: what.replace(LINK, "$1").split(/ \(|: /)[0] ?? "",
    // A Settings description is a sentence: the table leaves most without their period.
    summary: does.replace(POINTER, "").replace(LINK, "$1").trim().replace(/[^.]$/, "$&."),
    area,
  };
}

export function forkFeatures(page: string = forkPage): ForkFeature[] {
  // i18n-exempt: FORK.md's own heading, which finds its table
  return tableRows(page, "Every departure from upstream").flatMap(
    ([what = "", does = "", , area = ""]) =>
      area === NOT_LISTED ? [] : [feature(what, does, area)],
  );
}

/** The features upstream has since built its own way, each under `SUPERSEDED`. */
export function supersededForkFeatures(page: string = forkPage): ForkFeature[] {
  return tableRows(page, SUPERSEDED).map(([what = "", did = ""]) => feature(what, did, SUPERSEDED));
}

/**
 * The features under each area: the known areas first, then any a row added,
 * so none is hidden, and the superseded ones after them all.
 */
export function forkFeaturesByArea(features: ForkFeature[]): [string, ForkFeature[]][] {
  const areas = new Set<string>([...FORK_AREAS, ...features.map((feature) => feature.area)]);
  areas.delete(SUPERSEDED);
  return [...areas, SUPERSEDED]
    .map((area): [string, ForkFeature[]] => [
      area,
      features.filter((feature) => feature.area === area),
    ])
    .filter(([, inArea]) => inArea.length > 0);
}

/**
 * Settings → Features as the computer answers it to a phone: grouped and
 * ordered here, so the phone draws the desktop's list without its rules.
 */
export function forkFeatureList(page: string = forkPage) {
  return forkFeaturesByArea([...forkFeatures(page), ...supersededForkFeatures(page)]).map(
    ([area, features]) => ({
      area,
      superseded: area === SUPERSEDED,
      features: features.map(({ name, summary }) => ({ name, summary })),
    }),
  );
}
