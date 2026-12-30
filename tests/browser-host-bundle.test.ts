import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { standInAreas } from "../scripts/affected-journeys.ts";
import { bundleBrowserHost } from "./e2e/browserHostBundle";

// INF-1449: the journeys that bundle the browser host are requested by the areas its builder declares,
// so those must be what the bundle holds: a stale one runs them for nothing, a missing one runs none.
it("declares, for the journey chooser, the browser, host and process-table modules the bundle holds", async () => {
  const areas = standInAreas(readFileSync("tests/e2e/browserHostBundle.ts", "utf8"));
  // esbuild heads each module it puts in the file with the module's path.
  const held = [
    ...readFileSync(await bundleBrowserHost(), "utf8").matchAll(/^\/\/ (src\/\S+)$/gm),
  ].map((match) => match[1] ?? "");
  const covers = (area: string, file: string) =>
    area.endsWith("/") ? file.startsWith(area) : file === area;

  expect(held).toContain("src/main/host/chrome/chromeEngine.ts");
  expect(areas.filter((area) => !held.some((file) => covers(area, file)))).toEqual([]);
  expect(
    held.filter(
      (file) =>
        /^src\/(?:main|core\/browser|core\/placed)\//.test(file) &&
        !areas.some((area) => covers(area, file)),
    ),
  ).toEqual([]);
});
