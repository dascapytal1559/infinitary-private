import { rmSync } from "node:fs";
import { join } from "node:path";
import { FORK_STARS, SUPERSEDED, starredIn } from "@shared/forkFeatures";
import { invokeContract } from "@shared/ipc";
import { afterEach, expect, it } from "vitest";
import { harness } from "../../../tests/helpers/personalExtensionsHarness";
import { PersonalExtensions } from "../personal/personalExtensions";
import { SettingsStore } from "../storage/settingsStore";
import { forkStarHandlers } from "./forkStarHandlers";

const started: { service: PersonalExtensions; root: string }[] = [];
afterEach(() => {
  for (const { service, root } of started.splice(0)) {
    service.dispose();
    rmSync(root, { recursive: true, force: true });
  }
});

/**
 * The handlers over the first mate's real settings store and panel store, with
 * no panels: the pushes are the ones every window and phone would hear.
 */
async function handlers() {
  const h = await harness();
  const service = await PersonalExtensions.start({ ...h, enabled: false, watch: false });
  started.push({ service, root: join(h.workspaceDir, "..") });
  const settings = new SettingsStore(h.db);
  return { h, settings, ...forkStarHandlers({ settings, personal: service }) };
}

const read = async (answer: unknown) =>
  invokeContract["inf:fork:features"].response.parse(await answer);

/**
 * INF-190's approved plan: the phone's Features lists "the fork's features from
 * the computer's build as desktop Settings → Features does", superseded ones
 * last and greyed out. Data: this repository's own FORK.md.
 */
it("answers a phone with the fork's features by area, the superseded ones last and marked", async () => {
  const answer = await read((await handlers())["inf:fork:features"]());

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
  const answer = await read((await handlers())["inf:fork:features"]());

  const chevrons = answer[0]?.features.find((feature) => feature.name === "Select chevrons");
  expect(chevrons?.id).toBe("select-chevrons");
  expect(chevrons?.why).toBe(
    "The system arrow sits about 4 px inside the border, and padding cannot move it.",
  );
});

/**
 * INF-589's design pass, row 42, which the captain chose: "Save stars once on
 * the first mate's computer, in the panel store. A star set on one Mac shows on
 * the other Mac and the phone." Every window and phone reads and sets them
 * through these two requests, and each write is the store's notice they all hear.
 */
it("keeps the stars once in the first mate's panel store, and tells every window of each star", async () => {
  const { h, settings, ...channels } = await handlers();
  expect(starredIn(await read(channels["inf:fork:features"]()))).toEqual([]);

  const starred = await read(channels["inf:fork:star"]("Select chevrons", true));
  await channels["inf:fork:star"]("Project suns", true);
  expect(starredIn(starred)).toEqual(["Select chevrons"]);
  expect(h.store.get(FORK_STARS.extensionId, FORK_STARS.key)).toEqual([
    "Select chevrons",
    "Project suns",
  ]);
  expect(h.pushes).toContainEqual({
    channel: "inf:plugins:db",
    payload: { extensionId: "infinitary-fork", key: "stars" },
  });
  expect(settings.getAppearance()).not.toHaveProperty("starredForkFeatures");

  await channels["inf:fork:star"]("Select chevrons", false);
  expect(starredIn(await read(channels["inf:fork:features"]()))).toEqual(["Project suns"]);
  await channels["inf:fork:star"]("Project suns", false);
  expect(h.store.list(FORK_STARS.extensionId)).toEqual([]);
});

/**
 * Row 42's answer: "saved data moves once". The stars an earlier build saved
 * in the first mate's `fork-feature-stars` settings row are the store's after
 * the first read, and the row is gone.
 */
it("moves the stars an earlier build kept beside the look into the store, once", async () => {
  const { h, ...channels } = await handlers();
  h.db
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?)")
    .run("fork-feature-stars", JSON.stringify(["Project suns", "Select chevrons"]));

  expect(starredIn(await read(channels["inf:fork:features"]()))).toEqual([
    "Select chevrons",
    "Project suns",
  ]);
  expect(h.store.get(FORK_STARS.extensionId, FORK_STARS.key)).toEqual([
    "Project suns",
    "Select chevrons",
  ]);
  expect(h.db.prepare("SELECT 1 FROM settings WHERE key = 'fork-feature-stars'").get()).toBe(
    undefined,
  );
});
