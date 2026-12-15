import { FORK_AREAS, forkFeatures, SUPERSEDED } from "@shared/forkFeatures";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ForkTab } from "./ForkTab";
import { SETTINGS_QUIET_TEXT } from "./settingRows";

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

/**
 * The captain: "keep but grey out items that has been superceded by upstream
 * so we keep a record of how much our visions overlap. Order them at the
 * bottom." Data: FORK.md's "Superseded by upstream" table, which keeps the two
 * departures an upstream sync replaced at the captain's pick.
 */
it("keeps the features upstream superseded, greyed out after every area", () => {
  const page = renderToStaticMarkup(<ForkTab />);
  const [live = "", superseded = ""] = page.split("data-fork-superseded");
  // A name as React writes it into the markup, an apostrophe escaped.
  const markup = (text: string) => renderToStaticMarkup(<>{text}</>);

  for (const area of FORK_AREAS) expect(live).toContain(`>${area}<`);
  expect(superseded).toContain(`>${SUPERSEDED}<`);
  for (const name of ["Crew work titles", "The install check's patch refusal"]) {
    expect(live).not.toContain(`>${markup(name)}<`);
    expect(superseded).toContain(`color:${SETTINGS_QUIET_TEXT};font-weight:500">${markup(name)}<`);
    expect(superseded).toContain(`aria-label="${markup(name)}" aria-description="${SUPERSEDED}"`);
  }
  // No row in the usual title colour follows the group.
  expect(superseded).not.toContain("color:var(--fg-1)");
});
