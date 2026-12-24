import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { listedForkFeatures } from "./forkFeatures";
import { forkPictures, pictureOf } from "./forkPictures";

/**
 * The captain: "retroactively go through our forked features in the settings
 * page and attach screenshots or relevant graphics", "keep the pictures small".
 * Data: this repository's fork/pictures folder and FORK.md.
 */
const folder = join(import.meta.dirname, "../../fork/pictures");
const files = readdirSync(folder).filter((name) => name.endsWith(".png"));

it("names each picture for a feature Settings lists, so none is left behind by a rename", () => {
  const ids = new Set(listedForkFeatures().map(({ id }) => id));
  expect(files.filter((name) => !ids.has(pictureOf(name).id))).toEqual([]);
});

it("keeps each picture small", () => {
  const big = files.filter((name) => statSync(join(folder, name)).size > 150_000);
  expect(big).toEqual([]);
});

it("gives a before picture only to a feature that also has its after", () => {
  const found = forkPictures({
    "../../fork/pictures/project-suns.png": "/a.png",
    "../../fork/pictures/project-suns-before.png": "/b.png",
    "../../fork/pictures/panel-spacing.png": "/c.png",
  });
  expect(found.get("project-suns")).toEqual({ after: "/a.png", before: "/b.png" });
  expect(found.get("panel-spacing")).toEqual({ after: "/c.png" });
  const real = forkPictures(Object.fromEntries(files.map((name) => [`x/${name}`, name])));
  expect([...real].filter(([, one]) => one.before && !one.after)).toEqual([]);
});
