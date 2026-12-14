import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ForkTab } from "./ForkTab";
import { FORK_AREAS, forkFeatures } from "./forkFeatures";

/**
 * The captain: "Make a HTML version and add it as a section in settings so I
 * can view it in settings", kept current as fork changes land. Data: this
 * repository's own FORK.md.
 */
it("gives every listed row of FORK.md's table a name, a sentence and a known area", () => {
  // A row that fails here lacks its Area cell, or names one FORK_AREAS does not hold.
  const unfit = forkFeatures().filter(
    (feature) =>
      !(FORK_AREAS as readonly string[]).includes(feature.area) ||
      !feature.summary ||
      /[[\]()]/.test(feature.name),
  );
  expect(unfit).toEqual([]);
});

it("lists a fork feature in plain words under its area, and leaves out the list itself", () => {
  const page = renderToStaticMarkup(<ForkTab />);
  const home = page.slice(page.indexOf(">Home page<"), page.indexOf(">Cards<"));
  expect(home).toContain(">Project suns<");
  // The table's cell goes on to point at docs/crew-orbits.md.
  expect(home).toContain("and a project takes an icon.</div>");
  expect(page).not.toContain("docs/");
  expect(page).not.toContain(">This list<");
});
