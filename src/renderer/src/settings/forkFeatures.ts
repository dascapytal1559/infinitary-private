/**
 * The fork's departures from upstream, read from FORK.md's table as the app
 * is built, so Settings lists what this build holds and nothing keeps a
 * second copy (FORK.md, "Every departure from upstream").
 */
import forkPage from "../../../../FORK.md?raw";

export type ForkFeature = {
  name: string;
  /** What it does, as the table words it, without its pointers into the repository. */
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

/** A pointer to a docs page or a heading, with the section it names: no use outside the repository. */
const POINTER = /\s*\(?\[[^\]]*\]\((?:docs\/|#)[^)]*\)(?:, "[^"]*")?\)?/g;

const LINK = /\[([^\]]*)\]\([^)]*\)/g;

export function forkFeatures(page: string = forkPage): ForkFeature[] {
  // i18n-exempt: FORK.md's own heading, which finds its table
  const section = page.split("\n## Every departure from upstream\n")[1]?.split("\n## ")[0] ?? "";
  // The table's first two lines are its header and the rule under it.
  const rows = section
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .slice(2);
  return rows.flatMap((row) => {
    const [what = "", does = "", , area = ""] = row
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (area === NOT_LISTED) return [];
    return {
      // Each row's first cell is the feature's name, then its files in parentheses.
      name: what.replace(LINK, "$1").split(/ \(|: /)[0] ?? "",
      // A Settings description is a sentence: the table leaves most without their period.
      summary: does.replace(POINTER, "").replace(LINK, "$1").trim().replace(/[^.]$/, "$&."),
      area,
    };
  });
}

/** The features under each area: the known areas first, then any a row added, so none is hidden. */
export function forkFeaturesByArea(features: ForkFeature[]): [string, ForkFeature[]][] {
  const areas = new Set<string>([...FORK_AREAS, ...features.map((feature) => feature.area)]);
  return [...areas]
    .map((area): [string, ForkFeature[]] => [
      area,
      features.filter((feature) => feature.area === area),
    ])
    .filter(([, inArea]) => inArea.length > 0);
}
