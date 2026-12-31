import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BuildChangesAsk } from "@shared/buildChanges";
import type { Card } from "@shared/cards";
import type { FmEvent } from "@shared/events";
import { describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { freshDatabase } from "../../../tests/helpers/database";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { SettingsStore } from "../storage/settingsStore";
import { git } from "../workspace/git";
import { BUILD_CHANGES_CARD_ID, BuildChanges, UPSTREAM_CHANGES_CARD_ID } from "./buildChanges";

// The captain's ask, "show more of the changes i'd get if i build", as the plan they approved
// draws it: pressing "+N" brings the notes a build would bring up as one card, This fork open and
// upstream's areas folded, and What's new is left as it was. Each case is a real checkout with
// note files as changes add them, over the app's own card service.

const NOTES = "release-notes/changes";
const note = (id: string, title: string, area: string, kind = "improvement") => ({
  entries: [{ id, kind, title, area, body: `${title}.`, provenance: { origin: "change" } }],
  exclusions: [],
});
const FORK_NOTE = note("fork-orbits", "Orbits hold still", "fork");
const UPSTREAM_NOTE = note("activity-one-line", "Activity times stay on one line", "tasks", "fix");
const INTERNAL = {
  entries: [],
  exclusions: [{ id: "tidy-reads", reason: "The same reads in fewer passes." }],
};

async function checkout() {
  const repo = scratchDir("build-changes-");
  await git(repo, ["init", "-q", "-b", "main"]);
  await git(repo, ["config", "user.name", "Test"]);
  await git(repo, ["config", "user.email", "test@example.com"]);
  const commit = async (subject: string, files: Record<string, unknown> = {}) => {
    mkdirSync(join(repo, NOTES), { recursive: true });
    for (const [name, file] of Object.entries(files))
      writeFileSync(
        join(repo, NOTES, name),
        typeof file === "string" ? file : JSON.stringify(file),
      );
    await git(repo, ["add", "-A"]);
    await git(repo, ["commit", "-q", "--allow-empty", "-m", subject]);
    return (await git(repo, ["rev-parse", "HEAD"])).trim();
  };
  const running = await commit("chore: start");
  const events: FmEvent[] = [];
  const db = freshDatabase();
  let clock = 1000;
  const now = () => (clock += 1);
  const cards = setup(db, now).make(undefined, undefined, {
    broadcastEvent: (event) => events.push(event),
  });
  /** The app as a build of `built` starts it, with what its minute check runs. */
  const start = (built = running) => {
    const changes = new BuildChanges({ build: { repo, commit: built }, cards, now });
    let minute = () => {};
    changes.start({ register: (_name, _everyMs, run) => (minute = run) });
    return { changes, minute: () => minute() };
  };
  const card = (id = BUILD_CHANGES_CARD_ID): Card => {
    const up = cards.get(id);
    if (!up) throw new Error(`${id} is not on the stack`);
    return up;
  };
  return { repo, commit, running, events, cards, start, card, settings: new SettingsStore(db) };
}

const words = (body: string) =>
  body
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
/** Each area's heading with whether it starts open, in the card's order. */
const areas = (body: string) =>
  [...body.matchAll(/<details( open)?><summary>(.*?)\s</g)].map(([, open, name]) => [
    name,
    open !== undefined,
  ]);

describe("the card a press of +N brings up", { timeout: 30_000 }, () => {
  it("lists what the build brings: This fork open and first, upstream folded, internal changes only counted", async () => {
    const f = await checkout();
    await f.commit("fix(tasks): one line", { "activity.json": UPSTREAM_NOTE });
    await f.commit("refactor: tidy", { "tidy.json": INTERNAL });
    const main = await f.commit("feat(crew): hold", { "orbits.json": FORK_NOTE });

    await f.start().changes.show({
      stretch: "build",
      from: f.running.slice(0, 7),
      to: main.slice(0, 7),
    });

    const { title, body, actions } = f.card();
    expect(title).toBe("What Build brings");
    expect(actions).toEqual([]);
    expect(areas(body)).toEqual([
      ["This fork", true],
      [expect.any(String), false],
    ]);
    const said = words(body);
    expect(said).toContain("Orbits hold still.");
    expect(said).toContain("Activity times stay on one line.");
    expect(said).toContain("2 changes from 3 commits");
    expect(said).toContain(f.running.slice(0, 7));
    expect(said).toContain(main.slice(0, 7));
    expect(said).not.toContain("fewer passes");
  });

  it.each<[BuildChangesAsk["stretch"], string, string]>([
    ["building", BUILD_CHANGES_CARD_ID, "What this build brings"],
    ["restart", BUILD_CHANGES_CARD_ID, "What Restart brings"],
    ["adds", BUILD_CHANGES_CARD_ID, "What Build adds"],
    ["upstream", UPSTREAM_CHANGES_CARD_ID, "On upstream, not in main"],
  ])("names the %s stretch as the plan words it", async (stretch, id, title) => {
    const f = await checkout();
    const to = await f.commit("fix(tasks): one line", { "activity.json": UPSTREAM_NOTE });
    await f.start().changes.show({ stretch, from: f.running, to });
    expect(f.card(id).title).toBe(title);
    expect(words(f.card(id).body).includes("Build does not bring these")).toBe(
      stretch === "upstream",
    );
  });

  it("keeps one card over repeated presses, lists main's newer commits in it, and opens again after Got it", async () => {
    const f = await checkout();
    const first = await f.commit("feat(crew): hold", { "orbits.json": FORK_NOTE });
    const { changes } = f.start();
    const ask = { stretch: "build", from: f.running, to: first } as const;
    const shown = () => f.events.filter((event) => event.type === "open_card_shown").length;

    await changes.show(ask);
    const { createdAt } = f.card();
    await changes.show(ask);
    expect(f.card().createdAt).toBe(createdAt);
    expect(shown()).toBe(2);

    const next = await f.commit("fix(tasks): one line", { "activity.json": UPSTREAM_NOTE });
    await changes.show({ ...ask, to: next });
    expect(f.cards.snapshot().map(({ id }) => id)).toEqual([BUILD_CHANGES_CARD_ID]);
    expect(words(f.card().body)).toContain("Activity times stay on one line.");

    expect(f.cards.pressNote(f.card())).toBe("got-it");
    expect(f.cards.snapshot()).toEqual([]);
    await changes.show({ ...ask, to: next });
    expect(f.cards.snapshot().map(({ id }) => id)).toEqual([BUILD_CHANGES_CARD_ID]);
  });

  it("notifies nobody and writes nothing to What's new's record", async () => {
    const f = await checkout();
    const to = await f.commit("feat(crew): hold", { "orbits.json": FORK_NOTE });
    const before = f.settings.getReleaseTracking();
    await f.start().changes.show({ stretch: "build", from: f.running, to });
    expect(f.card().appNote).toBe(true);
    expect(f.settings.getReleaseTracking()).toEqual(before);
  });

  it("says so when the notes cannot be read, with the commits' own subjects", async () => {
    const f = await checkout();
    const to = await f.commit("feat(crew): hold <orbits>", { "orbits.json": "{ not a note" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await f.start().changes.show({ stretch: "build", from: f.running, to });
    const said = words(f.card().body);
    expect(said).toContain("could not be read");
    expect(said).toContain(`${to.slice(0, 7)} feat(crew): hold &lt;orbits&gt;`);
  });

  it("says in one line that every change is internal", async () => {
    const f = await checkout();
    const to = await f.commit("refactor: tidy", { "tidy.json": INTERNAL });
    await f.start().changes.show({ stretch: "build", from: f.running, to });
    const { body } = f.card();
    expect(words(body)).toMatch(/internal/i);
    expect(areas(body)).toEqual([]);
    expect(words(body)).not.toContain("refactor: tidy");
  });

  it("leaves when the build with its changes runs, and no sooner", async () => {
    const f = await checkout();
    const older = await f.commit("chore: step");
    const to = await f.commit("feat(crew): hold", { "orbits.json": FORK_NOTE });
    await f.start().changes.show({ stretch: "build", from: f.running, to });

    // Upstream's card is taken down in the same start, after the build's: its leaving says both were read.
    await f.start().changes.show({ stretch: "upstream", from: f.running, to: older });
    f.start(older);
    await vi.waitFor(() => expect(f.cards.get(UPSTREAM_CHANGES_CARD_ID)).toBeUndefined());
    expect(f.cards.get(BUILD_CHANGES_CARD_ID)).toBeDefined();

    f.start(to);
    await vi.waitFor(() => expect(f.cards.get(BUILD_CHANGES_CARD_ID)).toBeUndefined());
  });

  it("takes upstream's card down once a sync brings its changes into main", async () => {
    const f = await checkout();
    await git(f.repo, ["checkout", "-q", "-b", "upstream"]);
    const to = await f.commit("fix(tasks): one line", { "activity.json": UPSTREAM_NOTE });
    await git(f.repo, ["checkout", "-q", "main"]);
    const { changes, minute } = f.start();
    await changes.show({ stretch: "upstream", from: f.running, to });
    minute();
    // Same git command as the check's own, so the check above has answered by the time this one has.
    await git(f.repo, ["merge-base", "--is-ancestor", f.running, "main"]);
    expect(f.cards.get(UPSTREAM_CHANGES_CARD_ID)).toBeDefined();

    await git(f.repo, ["merge", "-q", "--ff-only", "upstream"]);
    minute();
    await vi.waitFor(() => expect(f.cards.get(UPSTREAM_CHANGES_CARD_ID)).toBeUndefined());
  });
});
