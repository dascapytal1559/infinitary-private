import { EventEmitter } from "node:events";
import { mkdirSync, type PathLike, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  STANDBY_APPLY_ORDER,
  STANDBY_FULL_ORDER,
  STANDBY_LACKS_ORDER,
  type StandbyOrderChannel,
  type StandbyView,
} from "@shared/standby";
import { afterEach, describe, expect, it, vi } from "vitest";
import { packSession } from "../../../tests/helpers/packedSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { PACK_BYTES } from "../homeMove/packs";
import { KEPT_JOBS_RECORD, walkRecordInTurns } from "../homeMove/record";
import { openable, partPathOf, savedBytes, standingForm } from "../storage/packedSessions";
import { STANDBY_COPY, STANDBY_DIR, StandbyKeeper } from "./keeper";
import { StandbyStream } from "./stream";

/**
 * Review of INF-1547: a computer that takes over at any moment opens every
 * word of a conversation, one that changed form on the home meanwhile
 * included. A real stream and a real copy, whose orders cross as JSON.
 */

/** Every watch the stream opened, told only what a test names: a real one names the two files of one change in either order, or a while apart. */
const watches = vi.hoisted(() => ({
  told: [] as { dir: string; heard: (event: string, name: string) => void }[],
}));

vi.mock("node:fs", async (load) => {
  const actual = await load<typeof import("node:fs")>();
  const watch = (
    dir: PathLike,
    _options: unknown,
    heard: (event: string, name: string) => void,
  ) => {
    watches.told.push({ dir: String(dir), heard });
    return Object.assign(new EventEmitter(), { close: () => {}, unref: () => {} });
  };
  return { ...actual, watch };
});

const RECORDED = readFileSync(
  join(
    import.meta.dirname,
    "../../../tests/fixtures/replay/handoff-approval/crewmates/8c300001/sessions/8c300001-235a-429d-a3ec-f812f73b4e00.jsonl",
  ),
);
/** Long enough to cross as a file of its own, where its compressed form crosses in a pack with others. */
const words = Buffer.concat(
  Array.from({ length: Math.ceil(PACK_BYTES / RECORDED.length) + 1 }, () => RECORDED),
);
const NAME = "8c300001-235a-429d-a3ec-f812f73b4e00.jsonl";
const PLACE = ["crewmates", "forecast", "sessions"];

const streams: StandbyStream[] = [];
afterEach(() => {
  for (const each of streams.splice(0)) each.dispose();
  watches.told = [];
});

/** What a closed task's conversation changes from, and what changes it. */
const CHANGES = {
  "is compressed": { packedAtFirst: false, change: (file: string) => void packSession(file) },
  "is written back": { packedAtFirst: true, change: (file: string) => void openable(file) },
};

function home(packedAtFirst: boolean) {
  const userData = scratchDir("standby-form-home-");
  const sessions = join(userData, ...PLACE);
  const file = join(sessions, NAME);
  mkdirSync(sessions, { recursive: true });
  writeFileSync(file, words);
  if (packedAtFirst) packSession(file);
  mkdirSync(join(userData, "kept"));
  writeFileSync(join(userData, ...KEPT_JOBS_RECORD.split("/")), "{}\n");
  const workDir = scratchDir("standby-form-copy-");
  const keeper = new StandbyKeeper({ workDir, log: () => {} });
  const copied = join(workDir, STANDBY_DIR, STANDBY_COPY, ...PLACE);
  const wholeThere = () => {
    const stands = standingForm(join(copied, NAME));
    return stands !== null && savedBytes(stands).equals(words);
  };
  let views: StandbyView[] = [];
  /** Whether the copy held the whole conversation after each order that changed it. */
  const held: boolean[] = [];
  const at: { listed?: () => void; order?: (channel: string) => void } = {};
  const once = (moment: "listed" | "order", channel = "") => {
    const run = at[moment];
    if (moment === "listed") at.listed = undefined;
    run?.(channel);
  };
  const stream = new StandbyStream({
    userData,
    claudeDir: null,
    stagingDir: join(scratchDir("standby-form-staging-"), "standby-stream"),
    pagesDatabases: () => [],
    ask: async (_deviceId, channel, args) => {
      once("order", channel);
      const answer = await keeper.answer(
        channel as StandbyOrderChannel,
        JSON.parse(JSON.stringify(args)),
      );
      if (channel === STANDBY_APPLY_ORDER || channel === STANDBY_FULL_ORDER)
        held.push(wholeThere());
      return JSON.parse(JSON.stringify(answer));
    },
    inReach: () => true,
    speaksCopy: () => true,
    speaksPacks: () => true,
    // Asked of the kept jobs' record alone, once a full copy has listed every file and measured none.
    speaksKeptJobs: () => {
      once("listed");
      return true;
    },
    onReach: () => () => {},
    emit: (next) => {
      views = next;
    },
    log: () => {},
    watchApart: false,
  });
  streams.push(stream);
  return {
    stream,
    sessions,
    file,
    copied,
    held,
    at,
    inSync: () =>
      vi.waitFor(() => expect(views.map(({ state }) => state)).toEqual(["in-sync"]), {
        interval: 5,
      }),
    /** The watch names one file of the task's sessions folder. */
    name: (name: string) => {
      const tasks = watches.told.find(({ dir }) => dir === join(userData, "crewmates"));
      if (!tasks) throw new Error("nothing watches the tasks' folders");
      tasks.heard("rename", join(...PLACE.slice(1), name));
    },
  };
}

describe.each(Object.entries(CHANGES))("a conversation that %s", (_, { packedAtFirst, change }) => {
  const before = packedAtFirst ? `${NAME}.zst` : NAME;
  const after = packedAtFirst ? NAME : `${NAME}.zst`;

  it("stays whole on a copy told first of the form that went, and long before the one that came", async () => {
    const { stream, sessions, file, copied, held, inSync, name } = home(packedAtFirst);
    stream.start();
    stream.name("one", true);
    await inSync();
    expect(readdirSync(copied)).toEqual([before]);

    change(file);
    expect(readdirSync(sessions)).toEqual([after]);
    name(before);
    await vi.waitFor(() => expect(readdirSync(copied)).toEqual([after]), { interval: 5 });
    name(after);
    stream.flush();
    await stream.settled();

    expect(readdirSync(copied)).toEqual([after]);
    expect(held).not.toContain(false);
  });

  it.each([
    [
      "listed the record and before it measured the file",
      (at: { listed?: () => void }, run: () => void) => {
        at.listed = run;
      },
    ],
    [
      "measured the file and before it sent it",
      (at: { order?: (channel: string) => void }, run: () => void) => {
        at.order = (channel) => {
          if (channel !== STANDBY_LACKS_ORDER) return;
          at.order = undefined;
          run();
        };
      },
    ],
  ])("after a full copy %s is in that copy whole", async (_, when) => {
    const { stream, sessions, file, copied, held, at, inSync } = home(packedAtFirst);
    when(at, () => change(file));
    stream.start();
    stream.name("one", true);
    await inSync();
    expect(readdirSync(sessions)).toEqual([after]);
    expect(readdirSync(copied)).toEqual([after]);
    expect(held).toEqual([true]);
  });

  it("while the record is being listed is still listed", async () => {
    const { sessions, file } = home(packedAtFirst);
    const userData = join(sessions, "..", "..", "..");
    const other = join(sessions, "a-second.jsonl");
    writeFileSync(other, words);
    if (packedAtFirst) packSession(other);
    const listed: string[] = [];
    let changed = "";
    await walkRecordInTurns(
      userData,
      null,
      ({ path }) => {
        if (!path.startsWith("crewmates/")) return;
        listed.push(path.replace(/\.zst$/, ""));
        // A disk lists a folder in an order of its own, so the one still to be measured changes.
        if (changed) return;
        changed = path.includes("a-second") ? file : other;
        change(changed);
      },
      { sliceMs: 0 },
    );
    expect(listed.sort()).toEqual(
      [NAME, "a-second.jsonl"].map((name) => [...PLACE, name].join("/")),
    );
  });
});

it("a conversation's part file reaches no copy, at the first copy, once a watch names it or in a look over the record", async () => {
  const { stream, sessions, file, copied, inSync, name } = home(false);
  const [early, late] = [partPathOf(file), partPathOf(file)];
  writeFileSync(early, words.subarray(0, 900));
  stream.start();
  stream.name("one", true);
  await inSync();
  expect(readdirSync(copied)).toEqual([NAME]);

  writeFileSync(late, words.subarray(0, 900));
  writeFileSync(join(sessions, "notes.md"), "Rain by noon.\n");
  name(late.slice(sessions.length + 1));
  name("notes.md");
  await vi.waitFor(() => expect(readdirSync(copied).sort()).toEqual([NAME, "notes.md"]), {
    interval: 5,
  });
  await stream.rescan();
  await stream.settled();
  expect(readdirSync(copied).sort()).toEqual([NAME, "notes.md"]);
});
