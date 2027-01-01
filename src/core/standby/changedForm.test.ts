import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  type PathLike,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { HOME_MOVE_MANIFEST } from "@shared/homeMove";
import {
  STANDBY_APPLY_ORDER,
  STANDBY_FULL_ORDER,
  STANDBY_LACKS_ORDER,
  type StandbyOrderChannel,
  type StandbyView,
} from "@shared/standby";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { unpackConversations } from "../../../scripts/unpack-conversations.ts";
import { packSession } from "../../../tests/helpers/packedSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { createKeyIdentity } from "../devices/identity";
import { PACK_BYTES } from "../homeMove/packs";
import { KEPT_JOBS_RECORD, listRecord, walkRecordInTurns } from "../homeMove/record";
import {
  openable,
  packedPathOf,
  partPathOf,
  savedBytes,
  standingForm,
} from "../storage/packedSessions";
import {
  markCompressed,
  marksCompressed,
  recordPersistedFormat,
} from "../storage/savedDataCompatibility";
import { jsonlFilesIn } from "../storage/sessionReader";
import { REDO_FILE, readStandbyState, STANDBY_COPY, STANDBY_DIR, StandbyKeeper } from "./keeper";
import { StandbyPeers } from "./peers";
import { StandbyStream } from "./stream";
import { readTakeOverAnswer, TakeOverHere, writeTakeOverAsk } from "./takeOver";

/**
 * A computer that takes over at any moment opens every word of a
 * conversation, one that changed form on the home meanwhile included. A real
 * stream and a real copy, whose orders cross as JSON.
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
  const lstatSync = (...asked: Parameters<typeof actual.lstatSync>) => {
    disk.look("lstatSync", asked[0]);
    return actual.lstatSync(...asked);
  };
  const listed = actual.readdirSync as (...asked: unknown[]) => unknown;
  const readdirSync = (...asked: unknown[]) => {
    disk.look("readdirSync", asked[0]);
    return listed(...asked);
  };
  const statSync = ((...asked: Parameters<typeof actual.statSync>) => {
    disk.look("statSync", asked[0]);
    return actual.statSync(...asked);
  }) as typeof actual.statSync;
  const existsSync = (path: PathLike) => path !== disk.unseen?.path && actual.existsSync(path);
  return { ...actual, watch, lstatSync, readdirSync, statSync, existsSync };
});

vi.mock("node:zlib", async (load) => {
  const actual = await load<typeof import("node:zlib")>();
  const zstdDecompress = ((...asked: Parameters<typeof actual.zstdDecompress>) => {
    if (!memory.short) return actual.zstdDecompress(...asked);
    // As Node.js answers when the decoder is given no memory.
    const failed = Object.assign(new Error("Allocation error : not enough memory"), {
      code: "ZSTD_error_memory_allocation",
    });
    setImmediate(() => asked[2](failed, Buffer.alloc(0)));
  }) as typeof actual.zstdDecompress;
  return { ...actual, zstdDecompress };
});

/** Whether the computer has too little memory to open a compressed file. */
const memory = vi.hoisted(() => ({ short: false }));

/** The home's disk: whether it fails every read and copy of a conversation, the one look it fails, which it read whole, and what runs once after its format marker was read. */
const disk = vi.hoisted(() => {
  const at = {
    failing: false,
    unseen: null as { call: string; path: string } | null,
    readWhole: [] as string[],
    markerRead: undefined as (() => void) | undefined,
    look(call: string, path: unknown) {
      if (at.unseen?.call !== call || at.unseen.path !== path) return;
      throw Object.assign(new Error(`EIO: i/o error, ${call}`), { code: "EIO" });
    },
  };
  return at;
});

vi.mock("node:fs/promises", async (load) => {
  const actual = await load<typeof import("node:fs/promises")>();
  const failWhileFull = async (path: unknown) => {
    if (!disk.failing || !String(path).includes(".jsonl")) return;
    // A real failure answers on a later turn, which leaves a loop that never ends one a test can time out.
    await new Promise((turn) => setImmediate(turn));
    throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
  };
  return {
    ...actual,
    open: async (...asked: Parameters<typeof actual.open>) => {
      disk.look("open", asked[0]);
      return actual.open(...asked);
    },
    readFile: async (...asked: Parameters<typeof actual.readFile>) => {
      disk.look("readFile", asked[0]);
      await failWhileFull(asked[0]);
      disk.readWhole.push(String(asked[0]));
      const bytes = await actual.readFile(...asked);
      if (String(asked[0]).endsWith("saved-data-format.json")) {
        const run = disk.markerRead;
        disk.markerRead = undefined;
        run?.();
      }
      return bytes;
    },
    stat: async (...asked: Parameters<typeof actual.stat>) => {
      disk.look("stat", asked[0]);
      return actual.stat(...asked);
    },
    copyFile: async (...asked: Parameters<typeof actual.copyFile>) => {
      await failWhileFull(asked[0]);
      return actual.copyFile(...asked);
    },
  };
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
  memory.short = false;
  Object.assign(disk, {
    failing: false,
    unseen: null,
    readWhole: [],
    markerRead: undefined,
  });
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
  recordPersistedFormat(userData);
  if (packedAtFirst) packSession(file);
  mkdirSync(join(userData, "kept"));
  writeFileSync(join(userData, ...KEPT_JOBS_RECORD.split("/")), "{}\n");
  const workDir = join(scratchDir("standby-form-copy-"), "work");
  const started = () => new StandbyKeeper({ workDir, log: () => {} });
  let keeper = started();
  const copy = join(workDir, STANDBY_DIR, STANDBY_COPY);
  const copied = join(copy, ...PLACE);
  const wholeThere = () => {
    const stands = standingForm(join(copied, NAME));
    return stands !== null && savedBytes(stands).equals(words);
  };
  let views: StandbyView[] = [];
  /** Whether the copy held the whole conversation after each order that changed it. */
  const held: boolean[] = [];
  /** Whether an older build, which reads no compressed conversation, could have taken over from the copy after an order that left it one. */
  const exposed: boolean[] = [];
  const at: {
    listed?: () => void;
    order?: (channel: string, asked: unknown) => void;
    failed?: () => void;
  } = {};
  let reach = (_deviceId: string) => {};
  const listed = () => {
    const run = at.listed;
    at.listed = undefined;
    run?.();
  };
  const stream = new StandbyStream({
    userData,
    claudeDir: null,
    stagingDir: join(scratchDir("standby-form-staging-"), "standby-stream"),
    pagesDatabases: () => [],
    ask: async (_deviceId, channel, args) => {
      at.order?.(channel, args);
      const answer = await keeper.answer(
        channel as StandbyOrderChannel,
        JSON.parse(JSON.stringify(args)),
      );
      if (channel === STANDBY_APPLY_ORDER || channel === STANDBY_FULL_ORDER) {
        held.push(wholeThere());
        exposed.push(existsSync(packedPathOf(join(copied, NAME))) && !marksCompressed(copy));
      }
      return JSON.parse(JSON.stringify(answer));
    },
    inReach: () => true,
    speaksCopy: () => true,
    speaksPacks: () => true,
    // Asked of the kept jobs' record alone, once a full copy has listed every file and measured none.
    speaksKeptJobs: () => {
      listed();
      return true;
    },
    onReach: (heard) => {
      reach = heard;
      return () => {};
    },
    emit: (next) => {
      views = next;
    },
    log: (line) => {
      if (!/ENOSPC|EIO|format marker|only with the marker/.test(line)) return;
      at.failed?.();
      // Its computer coming into reach ends the wait before the next try, which begins after this.
      setImmediate(() => reach("one"));
    },
    watchApart: false,
  });
  streams.push(stream);
  return {
    stream,
    userData,
    sessions,
    file,
    workDir,
    copy,
    copied,
    held,
    exposed,
    at,
    /** Beside the copy on its computer. */
    beside: (name: string) => join(workDir, STANDBY_DIR, name),
    /** The app on the copy's computer starts again. */
    restart: () => {
      keeper = started();
    },
    /** Its computer goes out of reach and comes back. */
    again: () => reach("one"),
    inSync: () =>
      vi.waitFor(() => expect(views.map(({ state }) => state)).toEqual(["in-sync"]), {
        interval: 5,
      }),
    /** The watch names the record's format marker. */
    nameMarker: () =>
      watches.told.find(({ dir }) => dir === userData)?.heard("rename", "saved-data-format.json"),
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
    const { stream, sessions, file, copied, held, exposed, inSync, name } = home(packedAtFirst);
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
    expect(exposed).not.toContain(true);
  });

  // A look that fails says nothing of the form that came, and the form that went is then the copy's only one.
  it("stays whole on a copy while the form that came cannot be looked at", async () => {
    const { stream, sessions, file, copied, held, at, inSync, name } = home(packedAtFirst);
    stream.start();
    stream.name("one", true);
    await inSync();

    change(file);
    disk.unseen = { call: "lstatSync", path: join(sessions, after) };
    const kept: string[][] = [];
    at.failed = () => {
      kept.push(readdirSync(copied));
      disk.unseen = null;
    };
    name(before);
    await vi.waitFor(() => expect(readdirSync(copied)).toEqual([after]), { interval: 5 });

    expect(kept).toEqual([[before]]);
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
      (at: { order?: (channel: string, asked: unknown) => void }, run: () => void) => {
        at.order = (channel) => {
          if (channel !== STANDBY_LACKS_ORDER) return;
          at.order = undefined;
          run();
        };
      },
    ],
  ])("after a full copy %s is in that copy whole", async (_, when) => {
    const { stream, sessions, file, copied, held, exposed, at, inSync } = home(packedAtFirst);
    when(at, () => change(file));
    stream.start();
    stream.name("one", true);
    await inSync();
    expect(readdirSync(sessions)).toEqual([after]);
    expect(readdirSync(copied)).toEqual([after]);
    expect(held).toEqual([true]);
    expect(exposed).toEqual([false]);
    // Long as it is, it crosses a piece at a time: up to eight files cross at once.
    expect(disk.readWhole).not.toContain(file);
  });

  it("while the record is being listed is still listed", async () => {
    const { userData, sessions, file } = home(packedAtFirst);
    // An hour before the first is compressed, as the pass does it.
    markCompressed(userData, true);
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

// An older build may take over from a copy at any moment, and shows nothing of a compressed conversation.
describe("a copy's format marker", () => {
  it("lets older builds in only with every conversation plain there", async () => {
    const { stream, userData, file, copy, copied, held, exposed, inSync, nameMarker } = home(true);
    stream.start();
    stream.name("one", true);
    await inSync();
    expect(marksCompressed(copy)).toBe(true);
    openable(file);
    markCompressed(userData, false);
    // The watch names the marker alone, long before the file.
    nameMarker();
    await vi.waitFor(() => expect(marksCompressed(copy)).toBe(false), { interval: 5 });
    expect(readdirSync(copied)).toEqual([NAME]);
    expect(held).not.toContain(false);
    expect(exposed).not.toContain(true);
  });

  // A long record crosses for over an hour, and the copy may have the marker of before from an earlier full copy.
  it("is there with the first conversation compressed while a full copy crossed", async () => {
    const { stream, file, copy, copied, exposed, at, inSync } = home(false);
    stream.start();
    stream.name("one", true);
    await inSync();
    stream.suspend();
    writeFileSync(file, Buffer.concat([words, RECORDED]));
    at.order = (channel) => {
      if (channel !== STANDBY_LACKS_ORDER) return;
      at.order = undefined;
      packSession(file);
    };
    stream.start();
    await vi.waitFor(() => expect(readdirSync(copied)).toEqual([`${NAME}.zst`]), { interval: 5 });
    expect(marksCompressed(copy)).toBe(true);
    expect(exposed).not.toContain(true);
  });

  it("is there again before a compressed conversation, though it was taken away on the copy's computer", async () => {
    const { stream, userData, file, copy, copied, exposed, again, inSync, name } = home(false);
    markCompressed(userData, true);
    stream.start();
    stream.name("one", true);
    await inSync();
    markCompressed(copy, false);
    again();
    packSession(file);
    name(NAME);
    await vi.waitFor(() => expect(readdirSync(copied)).toEqual([`${NAME}.zst`]), { interval: 5 });
    expect(marksCompressed(copy)).toBe(true);
    expect(exposed).not.toContain(true);
  });

  it("stays on a copy that came back while the record's own is missing", async () => {
    const { stream, userData, copy, exposed, at, again, inSync, nameMarker } = home(true);
    stream.start();
    stream.name("one", true);
    await inSync();
    rmSync(join(userData, "saved-data-format.json"));
    const kept: boolean[] = [];
    at.failed = () => {
      kept.push(marksCompressed(copy));
      markCompressed(userData, true);
    };
    again();
    nameMarker();
    await vi.waitFor(() => expect(kept).toEqual([true]), { interval: 5 });
    await inSync();
    expect(marksCompressed(copy)).toBe(true);
    expect(exposed).not.toContain(true);
  });

  it("is judged by the very bytes that cross, though the record's own is replaced as they are read", async () => {
    const { stream, userData, file, copy, copied, exposed, inSync, name } = home(false);
    stream.start();
    stream.name("one", true);
    await inSync();
    packSession(file);
    markCompressed(userData, false);
    disk.markerRead = () => markCompressed(userData, true);
    name(NAME);
    await vi.waitFor(() => expect(readdirSync(copied)).toEqual([`${NAME}.zst`]), { interval: 5 });
    expect(disk.markerRead).toBeUndefined();
    expect(marksCompressed(copy)).toBe(true);
    expect(exposed).not.toContain(true);
  });

  it("missing from the record fails a list of it that has a compressed conversation", () => {
    const { userData } = home(true);
    expect(listRecord(userData, null).map(({ path }) => path)).toContain("saved-data-format.json");
    markCompressed(userData, false);
    expect(() => listRecord(userData, null)).toThrow("only with the marker");
  });
});

// The person goes back to an older version on the copy's computer, which writes the copy's conversations back.
describe("a copy restored on its own computer", () => {
  it("keeps every word as the same conversation is compressed again on the home", async () => {
    const { stream, file, copy, copied, held, exposed, restart, again, inSync, name } = home(true);
    stream.start();
    stream.name("one", true);
    await inSync();
    expect(unpackConversations(copy)).toEqual({ restored: 1, failed: [] });
    expect(readdirSync(copied)).toEqual([NAME]);
    // Read on the home meanwhile, and compressed to the very bytes the copy had.
    openable(file);
    packSession(file);
    restart();
    again();
    name(NAME);
    name(`${NAME}.zst`);
    await vi.waitFor(() => expect(readdirSync(copied)).toEqual([`${NAME}.zst`]), { interval: 5 });
    expect(marksCompressed(copy)).toBe(true);
    expect(held).not.toContain(false);
    expect(exposed).not.toContain(true);
  });

  it("keeps the later words of a conversation that came compressed just before the home was lost", async () => {
    const { stream, userData, file, copy, copied, at, inSync, name } = home(false);
    markCompressed(userData, true);
    stream.start();
    stream.name("one", true);
    await inSync();
    const more = Buffer.concat([words, RECORDED]);
    writeFileSync(file, more);
    packSession(file);
    const lost = new Promise<void>((stopped) => {
      at.order = (channel, asked) => {
        if (channel !== STANDBY_APPLY_ORDER || !JSON.stringify(asked).includes('"gone"')) return;
        stream.suspend();
        stopped();
        throw new Error("the home stopped");
      };
    });
    name(NAME);
    await lost;
    expect(readdirSync(copied).sort()).toEqual([NAME, `${NAME}.zst`]);
    expect(unpackConversations(copy)).toEqual({ restored: 1, failed: [] });
    expect(readFileSync(join(copied, NAME)).equals(more)).toBe(true);
  });

  // The locks and the change to finish are found from the copy's place, so another name for it must not hide them.
  it("is refused with a change to finish by whatever name it is asked for", async () => {
    const { stream, copy, copied, beside, inSync } = home(true);
    stream.start();
    stream.name("one", true);
    await inSync();
    stream.suspend();
    writeFileSync(beside(REDO_FILE), "{}\n");
    const refused = (path: string, why: string) => {
      expect(() => unpackConversations(path)).toThrow(why);
      expect(readdirSync(copied)).toEqual([`${NAME}.zst`]);
      expect(marksCompressed(copy)).toBe(true);
    };
    const elsewhere = scratchDir("standby-form-names-");
    const standby = dirname(copy);
    symlinkSync(copy, join(elsewhere, "record"));
    refused(join(elsewhere, "record"), "not a folder of this record's own");
    symlinkSync(standby, join(elsewhere, "kept"));
    refused(join(elsewhere, "kept", STANDBY_COPY), "a change to finish");
    const shouted = join(dirname(standby), "Standby", "Copy");
    // A disk that tells the two names apart has nothing there.
    refused(shouted, existsSync(shouted) ? "a change to finish" : "ENOENT");

    const moved = join(elsewhere, "moved");
    renameSync(standby, moved);
    symlinkSync(moved, standby);
    refused(copy, "not a folder of this record's own");
    refused(join(moved, STANDBY_COPY), "outside the work folder that keeps it");
    rmSync(join(moved, REDO_FILE));
    refused(join(moved, STANDBY_COPY), "outside the work folder that keeps it");
  });

  it("is refused while a change cut short waits to be finished there, and is whole once it was", async () => {
    const { stream, userData, file, copy, copied, at, beside, restart, inSync, name } = home(false);
    markCompressed(userData, true);
    stream.start();
    stream.name("one", true);
    await inSync();
    // Its computer stops with the change written down, as the copy does first, and nothing of it applied.
    const cut = new Promise<void>((stopped) => {
      at.order = (channel, asked) => {
        if (channel !== STANDBY_APPLY_ORDER || !JSON.stringify(asked).includes(`${NAME}.zst`))
          return;
        writeFileSync(beside(REDO_FILE), JSON.stringify((asked as unknown[])[0]));
        stream.suspend();
        stopped();
        throw new Error("its computer stopped");
      };
    });
    packSession(file);
    name(NAME);
    await cut;
    expect(() => unpackConversations(copy)).toThrow("a change to finish");
    expect(marksCompressed(copy)).toBe(true);
    expect(readdirSync(copied)).toEqual([NAME]);

    restart();
    expect(readdirSync(copied)).toContain(`${NAME}.zst`);
    expect(unpackConversations(copy).failed).toEqual([]);
    restart();
    expect(readdirSync(copied)).toEqual([NAME]);
    expect(readFileSync(join(copied, NAME)).equals(words)).toBe(true);
    expect(marksCompressed(copy)).toBe(false);
  });
});

/** What the home last told a copy that takes over, as far as these need it. */
const HOME = {
  name: "MacBook Pro",
  from: { userData: "/old/userData", homeDir: "/Users/captain" },
  projects: [],
  signIns: { providers: [], forges: [] },
  homeNumber: 1,
  copies: [],
};

/** What another computer that keeps `workDir` answers a copy that asks. */
function copyOf(workDir: string): StandbyPeers {
  const identity = createKeyIdentity("Firstmate device");
  const peers = new StandbyPeers({
    workDir,
    own: { deviceId: "mac-studio", key: identity.key, cert: identity.cert },
    hosts: () => [],
    port: 0,
    homeNumber: () => 1,
    log: () => {},
  });
  onTestFinished(() => peers.stop());
  return peers;
}

/**
 * The computer that keeps `workDir` takes over, bringing in the newer copy of
 * `peers` when they are given; answers the record its first mate starts from,
 * which holds what the list of files names and nothing else. The disk fails the
 * call `unseen` names at its path among the files laid out for it.
 */
async function takeOver(
  workDir: string,
  { peers, unseen }: { peers?: StandbyPeers; unseen?: { call: string; path: string } } = {},
): Promise<{ record: string; log: string[] }> {
  const { stream, seq } = readStandbyState(workDir);
  writeFileSync(
    join(workDir, STANDBY_DIR, "home.json"),
    JSON.stringify({ ...HOME, stream, seq, at: Date.now() }),
  );
  const laid = scratchDir("standby-form-taken-");
  const log: string[] = [];
  const id = randomUUID();
  const files = join(laid, id, "files");
  const record = join(laid, "record");
  if (unseen) disk.unseen = { call: unseen.call, path: join(files, ...unseen.path.split("/")) };
  const here = new TakeOverHere({
    workDir,
    own: async () => ({ deviceId: "mac-mini", name: "Mac mini" }),
    homeNumber: () => 1,
    inReach: () => false,
    firstMateHere: async () => false,
    filesOf: () => files,
    arrive: async () => {
      const manifest = JSON.parse(readFileSync(join(files, HOME_MOVE_MANIFEST), "utf8"));
      for (const { path } of manifest.files) {
        const place = join(record, ...path.split("/"));
        mkdirSync(dirname(place), { recursive: true });
        renameSync(join(files, ...path.split("/")), place);
      }
      return { addresses: [] };
    },
    started: () => {},
    copies: peers
      ? {
          inReach: () => [{ deviceId: "mac-studio", name: "Mac Studio", gathers: true }],
          ask: async (_deviceId, channel, args) =>
            JSON.parse(
              JSON.stringify(await peers.answerCopy(channel, JSON.parse(JSON.stringify(args)))),
            ),
        }
      : undefined,
    log: (line) => log.push(line),
    lookMs: 20,
  });
  onTestFinished(() => here.dispose());
  writeTakeOverAsk(workDir, { version: 1, id, at: Date.now() });
  here.start();
  const answer = await vi.waitFor(
    () => {
      const said = readTakeOverAnswer(workDir);
      if (said?.id !== id || said.state === "running") throw new Error("no answer to this ask yet");
      return said;
    },
    { interval: 5, timeout: 4000 },
  );
  here.dispose();
  if (answer.state === "refused") throw new Error(answer.text);
  return { record, log };
}

// Its computer takes over with the conversation's later words compressed beside an older plain file.
describe("a home lost just after it sent a conversation compressed", () => {
  /** That copy, whose plain file is the first 900 bytes: too few for the pass that compresses ever to look at. */
  async function lost() {
    const at = home(false);
    const { stream, userData, file, copied, inSync, name } = at;
    writeFileSync(file, words.subarray(0, 900));
    markCompressed(userData, true);
    stream.start();
    stream.name("one", true);
    await inSync();
    writeFileSync(file, words);
    packSession(file);
    const stopped = new Promise<void>((stop) => {
      at.at.order = (channel, asked) => {
        if (channel !== STANDBY_APPLY_ORDER || !JSON.stringify(asked).includes('"gone"')) return;
        stream.suspend();
        stop();
        throw new Error("the home stopped");
      };
    });
    name(NAME);
    await stopped;
    expect(readdirSync(copied).sort()).toEqual([NAME, `${NAME}.zst`]);
    return at;
  }

  /** A computer whose own copy, one change behind that of `workDir`, holds nothing yet. */
  function olderThan(workDir: string): string {
    const older = join(scratchDir("standby-form-older-"), "work");
    mkdirSync(join(older, STANDBY_DIR, STANDBY_COPY), { recursive: true });
    const kept = JSON.parse(readFileSync(join(workDir, STANDBY_DIR, "state.json"), "utf8"));
    writeFileSync(
      join(older, STANDBY_DIR, "state.json"),
      JSON.stringify({ ...kept, seq: kept.seq - 1 }),
    );
    return older;
  }

  it.each(["its own copy", "a newer copy brought in from another computer"])(
    "leaves a reopened task every word to go on from, taken over from %s",
    async (from) => {
      const { workDir, copied } = await lost();
      const taking = from === "its own copy" ? workDir : olderThan(workDir);
      const { record } = await takeOver(
        taking,
        taking === workDir ? {} : { peers: copyOf(workDir) },
      );
      const sessions = join(record, ...PLACE);
      expect(readdirSync(sessions)).toEqual([`${NAME}.zst`]);
      expect(marksCompressed(record)).toBe(true);
      expect(jsonlFilesIn(sessions)).toEqual([join(sessions, NAME)]);
      appendFileSync(join(sessions, NAME), "{}\n");
      expect(readdirSync(sessions)).toEqual([NAME]);
      expect(
        readFileSync(join(sessions, NAME)).equals(Buffer.concat([words, Buffer.from("{}\n")])),
      ).toBe(true);
      // The copy it was taken from stays as it was.
      expect(readdirSync(copied).sort()).toEqual([NAME, `${NAME}.zst`]);
    },
  );

  it("still gives the person their first mate where each form has words of its own, and keeps both", async () => {
    const { workDir, copied } = await lost();
    const other = Buffer.concat([words.subarray(0, 900), Buffer.from("{}\n")]);
    writeFileSync(join(copied, NAME), other);
    const { record, log } = await takeOver(workDir);
    const sessions = join(record, ...PLACE);
    expect(readdirSync(sessions).sort()).toEqual([NAME, `${NAME}.zst`]);
    expect(readFileSync(join(sessions, NAME)).equals(other)).toBe(true);
    expect(savedBytes(join(sessions, `${NAME}.zst`)).equals(words)).toBe(true);
    expect(log.join("\n")).toContain(`both forms of ${[...PLACE, NAME].join("/")}`);
  });

  it.each([
    ["cut short", (whole: Buffer) => whole.subarray(0, 40)],
    [
      "changed in its last byte",
      (whole: Buffer) => whole.fill(~(whole.at(-1) ?? 0), whole.length - 1),
    ],
    ["blank", (whole: Buffer) => whole.fill(0)],
  ])(
    "still gives the person their first mate where the compressed form is %s, and keeps both",
    async (_, damage) => {
      const { workDir, copied } = await lost();
      const packed = join(copied, `${NAME}.zst`);
      const damaged = damage(readFileSync(packed));
      writeFileSync(packed, damaged);
      const { record } = await takeOver(workDir);
      const sessions = join(record, ...PLACE);
      expect(readdirSync(sessions).sort()).toEqual([NAME, `${NAME}.zst`]);
      expect(readFileSync(join(sessions, `${NAME}.zst`)).equals(damaged)).toBe(true);
    },
  );

  it("starts no first mate while there is too little memory to compare the two forms, and one from the whole record after", async () => {
    const { workDir } = await lost();
    memory.short = true;
    await expect(takeOver(workDir)).rejects.toThrow("not enough memory");
    memory.short = false;
    const { record } = await takeOver(workDir);
    expect(readdirSync(join(record, ...PLACE))).toEqual([`${NAME}.zst`]);
  });

  // An older app would open a record without its mark, and a list without the conversation loses it.
  // Two forms never compared both stand, and a reopened task goes on in the older one.
  it.each([
    ["stat", "saved-data-format.json"],
    ["stat", [...PLACE, `${NAME}.zst`].join("/")],
    ["readFile", [...PLACE, `${NAME}.zst`].join("/")],
    ["open", [...PLACE, NAME].join("/")],
  ])(
    "starts no first mate while %s fails at %s among its files, and one from the whole record after",
    async (call, path) => {
      const unseen = { call, path };
      const { workDir } = await lost();
      await expect(takeOver(workDir, { unseen })).rejects.toThrow("EIO");
      disk.unseen = null;
      const { record } = await takeOver(workDir);
      expect(readdirSync(join(record, ...PLACE))).toEqual([`${NAME}.zst`]);
      expect(marksCompressed(record)).toBe(true);
    },
  );

  it("takes no newer copy with a folder its computer cannot list, and all of it once it can", async () => {
    const { workDir, copied } = await lost();
    const taking = olderThan(workDir);
    const peers = copyOf(workDir);
    disk.unseen = { call: "readdirSync", path: copied };
    await expect(takeOver(taking, { peers })).rejects.toThrow("EIO");
    disk.unseen = null;
    const { record } = await takeOver(taking, { peers });
    expect(readdirSync(join(record, ...PLACE))).toEqual([`${NAME}.zst`]);
  });
});

// A file the home cannot read now is not a file that went.
describe.each([
  ["plain", [NAME]],
  ["compressed", [`${NAME}.zst`]],
  ["in both forms", [NAME, `${NAME}.zst`]],
])("a conversation that stands %s while the home's disk is full", (_, stands) => {
  const full = () => {
    const at = home(!stands.includes(NAME));
    if (stands.length === 2) {
      packSession(at.file);
      writeFileSync(at.file, words);
    }
    let failures = 0;
    at.at.failed = () => {
      failures += 1;
      disk.failing = false;
    };
    return { ...at, failures: () => failures };
  };

  it("reaches a first copy whole once there is room", async () => {
    const { stream, copied, held, inSync, failures } = full();
    disk.failing = true;
    stream.start();
    stream.name("one", true);
    await inSync();
    expect(failures()).toBe(1);
    expect(held).toEqual([true]);
    expect(readdirSync(copied).sort()).toEqual(stands);
  });

  it("stays whole on a copy that has it", async () => {
    const { stream, copied, held, inSync, name, failures } = full();
    stream.start();
    stream.name("one", true);
    await inSync();
    disk.failing = true;
    for (const each of stands) name(each);
    await vi.waitFor(() => expect(failures()).toBe(1), { interval: 5 });
    await inSync();
    await stream.settled();
    expect(held).not.toContain(false);
    expect(readdirSync(copied).sort()).toEqual(stands);
  });
});

it.each([
  ["the plain one", "lstatSync", [NAME]],
  ["their folder", "lstatSync", []],
  ["what their folder lists", "readdirSync", []],
  ["the format marker", "lstatSync", ["..", "..", "..", "saved-data-format.json"]],
])(
  "a conversation in both forms reaches a first copy in both, though a look at %s fails at first",
  async (_, call, below) => {
    const { stream, sessions, file, copied, held, at, inSync } = home(false);
    packSession(file);
    // Gone on in since, so the compressed one alone would lack its last words.
    const more = Buffer.concat([words, RECORDED]);
    writeFileSync(file, more);
    disk.unseen = { call, path: join(sessions, ...below) };
    const failed = vi.fn(() => {
      disk.unseen = null;
    });
    at.failed = failed;
    stream.start();
    stream.name("one", true);
    await inSync();
    expect(failed).toHaveBeenCalledOnce();
    expect(held).toHaveLength(1);
    expect(readdirSync(copied).sort()).toEqual([NAME, `${NAME}.zst`]);
    expect(savedBytes(join(copied, NAME)).equals(more)).toBe(true);
  },
);

it("a conversation's part file reaches no copy, at the first copy, once a watch names it or in a look over the record", async () => {
  const { stream, sessions, file, copied, inSync, name } = home(false);
  const [early, late] = [partPathOf(file), partPathOf(file)];
  writeFileSync(early, words.subarray(0, 900));
  // Of the same name, but not among a task's conversations: a file of the record like any other.
  const evidence = join(dirname(sessions), "evidence");
  const kept = join(dirname(dirname(copied)), "forecast", "evidence");
  mkdirSync(evidence);
  writeFileSync(join(evidence, basename(early)), "A saved part.\n");
  stream.start();
  stream.name("one", true);
  await inSync();
  expect(readdirSync(copied)).toEqual([NAME]);
  expect(readdirSync(kept)).toEqual([basename(early)]);

  writeFileSync(late, words.subarray(0, 900));
  writeFileSync(join(evidence, basename(late)), "Another saved part.\n");
  writeFileSync(join(sessions, "notes.md"), "Rain by noon.\n");
  name(late.slice(sessions.length + 1));
  name("notes.md");
  await vi.waitFor(() => expect(readdirSync(copied).sort()).toEqual([NAME, "notes.md"]), {
    interval: 5,
  });
  await stream.rescan();
  await stream.settled();
  expect(readdirSync(copied).sort()).toEqual([NAME, "notes.md"]);
  expect(readdirSync(kept).sort()).toEqual([early, late].map((path) => basename(path)).sort());
});
