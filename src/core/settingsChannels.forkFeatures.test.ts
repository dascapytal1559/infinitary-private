import { SUPERSEDED } from "@shared/forkFeatures";
import { invokeContract } from "@shared/ipc";
import { expect, it } from "vitest";
import { plainSettingsChannels } from "./settingsChannels";

/**
 * INF-190's approved plan: the phone's Features lists "the fork's features from
 * the computer's build as desktop Settings → Features does", superseded ones
 * last and greyed out. Data: this repository's own FORK.md.
 */
it("answers a phone with the fork's features by area, the superseded ones last and marked", () => {
  // The read asks no service: the list is the build's own.
  const answer = invokeContract["inf:fork:features"].response.parse(
    plainSettingsChannels({} as Parameters<typeof plainSettingsChannels>[0])["inf:fork:features"](),
  );

  expect(answer.map((group) => group.area)).toEqual([
    "Settings",
    "Home page",
    "Cards",
    "Updates and builds",
    "Checks and tooling",
    SUPERSEDED,
  ]);
  expect(answer.filter((group) => group.superseded).map((group) => group.area)).toEqual([
    SUPERSEDED,
  ]);
  const suns = answer[1]?.features.find((feature) => feature.name === "Project suns");
  // The table's cell goes on to point at docs/crew-orbits.md, which a phone cannot open.
  expect(suns?.summary).toMatch(/and a project takes an icon\.$/);
  expect(answer.at(-1)?.features.map((feature) => feature.name)).toContain("Crew work titles");
});
