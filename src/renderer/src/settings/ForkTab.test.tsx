import { FORK_AREAS, forkFeatures, SUPERSEDED } from "@shared/forkFeatures";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FeaturePictures, ForkTab } from "./ForkTab";

/**
 * The captain: "Make a HTML version and add it as a section in settings so I
 * can view it in settings", kept current as fork changes land. Data: this
 * repository's own FORK.md.
 */
it("gives every listed row of FORK.md's table a name, a sentence, a Why and a known area", () => {
  // A row that fails here lacks its Area cell, or names one FORK_AREAS does not hold.
  const unfit = forkFeatures().filter(
    (feature) =>
      !(FORK_AREAS as readonly string[]).includes(feature.area) ||
      !feature.summary ||
      !feature.why ||
      /[[\]()]/.test(feature.name),
  );
  expect(unfit).toEqual([]);
});

it("lists a feature under its area, tells it without its pointers, and leaves out the list itself", () => {
  const page = renderToStaticMarkup(<ForkTab />);
  const home = page.slice(page.indexOf(">Home page<"), page.indexOf(">Cards<"));
  expect(home).toContain(">Project suns<");
  expect(page).not.toContain(">This list<");
  const suns = forkFeatures().find((feature) => feature.id === "project-suns");
  // The table's cell goes on to point at docs/crew-orbits.md.
  expect(suns?.summary).toMatch(/and a project takes an icon\.$/);
});

/**
 * The captain: "keep but grey out items that has been superceded by upstream
 * so we keep a record of how much our visions overlap. Order them at the
 * bottom." Data: FORK.md's "Superseded by upstream" table, which keeps the two
 * departures an upstream sync replaced at the captain's pick.
 */
it("keeps the features upstream superseded, greyed out after every area", () => {
  const page = renderToStaticMarkup(<ForkTab />);
  const [live = "", superseded = ""] = page.split(`data-list-group="${SUPERSEDED}"`);

  for (const area of FORK_AREAS) expect(live).toContain(`data-list-group="${area}"`);
  expect(live).not.toContain("data-quiet");
  for (const id of ["crew-work-titles", "the-install-checks-patch-refusal"])
    expect(superseded).toMatch(
      new RegExp(`data-list-row="${id}" data-quiet=""[^>]*aria-description="${SUPERSEDED}"`),
    );
  // Every row after the group's head is grey, and no other group follows it.
  expect(superseded.split("data-list-row=")).toHaveLength(superseded.split("data-quiet").length);
  expect(superseded).not.toContain("data-list-group=");
});

/** The captain: "attach screenshots ... before and after where that shows the change". */
it("draws a feature's before and after pictures with their captions, and nothing without any", () => {
  const pictures = new Map([["project-suns", { before: "/b.png", after: "/a.png" }]]);
  const shown = renderToStaticMarkup(
    <FeaturePictures id="project-suns" name="Project suns" pictures={pictures} />,
  );
  expect(shown).toContain('src="/b.png" alt="Project suns\u2003Before"');
  expect(shown).toContain('src="/a.png" alt="Project suns\u2003After"');
  expect(
    renderToStaticMarkup(
      <FeaturePictures id="crew-motion" name="Crew motion" pictures={pictures} />,
    ),
  ).toBe("");
});

it("shows an after picture alone with no caption", () => {
  const pictures = new Map([["panel-spacing", { after: "/c.png" }]]);
  const shown = renderToStaticMarkup(
    <FeaturePictures id="panel-spacing" name="Panel spacing" pictures={pictures} />,
  );
  expect(shown).toContain('alt="Panel spacing"');
  expect(shown).not.toContain("figcaption");
});
