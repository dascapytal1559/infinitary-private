import { SUPERSEDED } from "@shared/forkFeatures";
import { invokeContract } from "@shared/ipc";
import type { Appearance } from "@shared/preferences";
import { expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { forkStarHandlers } from "./forkStarHandlers";

/**
 * The handlers over a real settings store. The look's own write is the store's
 * here: the dispatcher's also pushes the new look to every window.
 */
function handlers(settings = new SettingsStore(openInMemoryDatabase())) {
  const setLook = async (look: Appearance) => {
    settings.setAppearance(look);
    return settings.getAppearance();
  };
  return { settings, ...forkStarHandlers({ settings }, setLook) };
}

const read = async (answer: unknown) =>
  invokeContract["inf:fork:features"].response.parse(await answer);

const starredIn = (list: Awaited<ReturnType<typeof read>>) =>
  list.flatMap((area) => area.features.filter((feature) => feature.starred).map((f) => f.name));

/**
 * INF-190's approved plan: the phone's Features lists "the fork's features from
 * the computer's build as desktop Settings → Features does", superseded ones
 * last and greyed out. Data: this repository's own FORK.md.
 */
it("answers a phone with the fork's features by area, the superseded ones last and marked", async () => {
  const answer = await read(handlers()["inf:fork:features"]());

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

/**
 * INF-489's approved plan, part iphone-features: a feature opens a page of its
 * own, and a message sent from it names the feature by the row id the desktop's
 * page sends (INF-488). Data: this repository's own FORK.md.
 */
it("answers each feature's row id and why the fork has it, past the read's own shape", async () => {
  const answer = await read(handlers()["inf:fork:features"]());

  const chevrons = answer[0]?.features.find((feature) => feature.name === "Select chevrons");
  expect(chevrons?.id).toBe("select-chevrons");
  expect(chevrons?.why).toBe(
    "The system arrow sits about 4 px inside the border, and padding cannot move it.",
  );
});

/**
 * INF-589's design pass, row 39, which the captain chose: "The phone shows and
 * sets the computer's stars. A star set anywhere shows everywhere." The stars
 * are the look's, which the desktop's Settings → Features reads and saves.
 */
it("answers the computer's stars with the list, and a phone's star sets the look's", async () => {
  const { settings, ...channels } = handlers();
  settings.setAppearance({ theme: "dark", starredForkFeatures: ["Project suns"] });
  expect(starredIn(await read(channels["inf:fork:features"]()))).toEqual(["Project suns"]);

  const starred = await read(channels["inf:fork:star"]("Select chevrons", true));
  expect(starredIn(starred)).toEqual(["Select chevrons", "Project suns"]);
  expect(settings.getAppearance().starredForkFeatures).toEqual(["Project suns", "Select chevrons"]);

  await channels["inf:fork:star"]("Project suns", false);
  expect(settings.getAppearance().starredForkFeatures).toEqual(["Select chevrons"]);
  await channels["inf:fork:star"]("Select chevrons", false);
  expect(settings.getAppearance().starredForkFeatures).toBeUndefined();
  expect(settings.getAppearance().theme).toBe("dark");
});
