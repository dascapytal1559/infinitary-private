import { readFileSync } from "node:fs";

export { fillMapPart, MAP_DATA } from "./architectureMap";

/**
 * INF-3881: the map part as the Advanced architecture runbook ships it, which a card copies whole.
 * Kept separate from `./architectureMap` so browser tests importing `fillMapPart` and `MAP_DATA`
 * never pull `node:fs` into client code.
 */
export const MAP_PART = readFileSync(
  new URL(
    "../../resources/runbooks/architecture/skills/advanced-architecture/parts/map.html",
    import.meta.url,
  ),
  "utf8",
);
