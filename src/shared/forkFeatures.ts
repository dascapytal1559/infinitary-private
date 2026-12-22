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
import { type ForkFeature, listedRows, SUPERSEDED, supersededRows } from "./forkTable.ts";

export { type ForkFeature, SUPERSEDED };

/** The areas in the order Settings shows them; FORK.md gives each row one. */
// i18n-exempt: matched against FORK.md's own cells, which the section shows as written
export const FORK_AREAS = [
  "Settings",
  "Home page",
  "Cards",
  "Updates and builds",
  "Checks and tooling",
] as const;

export function forkFeatures(page: string = forkPage): ForkFeature[] {
  return listedRows(page);
}

/** The features upstream has since built its own way, each under `SUPERSEDED`. */
export function supersededForkFeatures(page: string = forkPage): ForkFeature[] {
  return supersededRows(page);
}

/** Every feature Settings lists, the superseded ones last. */
export const listedForkFeatures = (page: string = forkPage): ForkFeature[] => [
  ...forkFeatures(page),
  ...supersededForkFeatures(page),
];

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
 * Given the look's stars, each feature says whether it is starred, by name as
 * the desktop saves them.
 */
export function forkFeatureList(page: string = forkPage, starred?: readonly string[]) {
  return forkFeaturesByArea(listedForkFeatures(page)).map(([area, features]) => ({
    area,
    superseded: area === SUPERSEDED,
    features: features.map(({ id, name, summary, why }) => ({
      id,
      name,
      summary,
      why,
      ...(starred ? { starred: starred.includes(name) } : {}),
    })),
  }));
}

/**
 * Where the stars live: one key of the panel store on the first mate's
 * computer, under an id of the fork's own. A write there reaches every window,
 * this computer's and another's alike, as an `inf:plugins:db` notice naming
 * this id, on which Settings → Features reads the stars again.
 */
export const FORK_STARS = { extensionId: "infinitary-fork", key: "stars" } as const;

/** The names a list `forkFeatureList` answered marks starred. */
export function starredIn(
  areas: readonly { features: readonly { name: string; starred?: boolean }[] }[],
): string[] {
  return areas.flatMap(({ features }) =>
    features.filter((feature) => feature.starred).map(({ name }) => name),
  );
}

/** One area of Settings → Features as the computer answers it to a phone. */
export type ForkFeatureArea = ReturnType<typeof forkFeatureList>[number];
