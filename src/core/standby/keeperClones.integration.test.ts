import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  STANDBY_APPLY_ORDER,
  STANDBY_FULL_ORDER,
  STANDBY_HELLO_ORDER,
  STANDBY_LACKS_ORDER,
  STANDBY_PACK_ORDER,
  type StandbyOrderChannel,
  type StandbyView,
} from "@shared/standby";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectBytesEqual } from "../../../tests/helpers/expectBytes";
import { recordDigest } from "../../../tests/helpers/recordDigest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { watchFolder } from "../folderWatch";
import { PACK_BYTES, packBytes, sha256Of, unpackBytes } from "../homeMove/packs";
import { openDatabase } from "../storage/db";
import { privateCopy } from "../storage/privateCopy";
import { unsharedBytes } from "../workspace/macFiles";
import { CopySender } from "./copyPacks";
import { STANDBY_COPY, STANDBY_DIR, StandbyKeeper } from "./keeper";
import { Endings } from "./known";
import { StandbyStream } from "./stream";
import { layCopy } from "./takeOver";

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0).reverse()) close();
  vi.restoreAllMocks();
});

/** Writes `file` until `heard` holds: macOS delivers events to a new watch only once it is live. */
async function writtenAndHeard(file: string, heard: () => boolean): Promise<void> {
  await expect
    .poll(
      () => {
        if (!heard()) writeFileSync(file, `${performance.now()}`);
        return heard();
      },
      { timeout: 10_000, interval: 100 },
    )
    .toBe(true);
}

// Outside issue #1061 (INF-12550): on a Mac the receiving computer still
// clones its blobs with clonefile(2) so a full copy and whole-file change
// share every byte, while the sending home avoids clonefile(2) on watched
// record files so macOS does not report them as changed in an endless loop.
describe.runIf(process.platform === "darwin")("a full copy on a Mac's own disk", () => {
  const STREAM = "2b0f5a0e-1f63-4a35-9d5b-1c1f6a3f0c11";
  const bytes = Buffer.alloc(1024 * 1024, "a line of a transcript\n");
  const sha256 = sha256Of(bytes);

  it("puts a file in place, and a change of a whole file, sharing the bytes that crossed", async () => {
    const workDir = scratchDir("infinitary-standby-clones-");
    const keeper = new StandbyKeeper({ workDir, log: () => {} });
    const at = join(workDir, STANDBY_DIR);
    const file = { path: "tasks/a", size: bytes.length, sha256 };
    const cross = async () => {
      await keeper.answer(STANDBY_HELLO_ORDER, []);
      await keeper.answer(STANDBY_LACKS_ORDER, [{ files: [file] }]);
      await keeper.answer(STANDBY_PACK_ORDER, [{ files: [file], ...(await packBytes(bytes)) }]);
    };
    const part = { stream: STREAM, seq: 1, at: 1 };
    await cross();
    await keeper.answer(STANDBY_FULL_ORDER, [{ ...part, part: 0, last: false, files: [file] }]);
    expect(await unsharedBytes(join(at, "incoming", "tasks", "a"))).toBe(0);
    await keeper.answer(STANDBY_FULL_ORDER, [{ ...part, part: 1, last: true, files: [] }]);

    await cross();
    // A second name for the blob's bytes, since the change lets go of the blob itself.
    privateCopy(join(at, "blobs", sha256), join(workDir, "kept"));
    const change = { kind: "file", seq: 2, at: 2, path: "tasks/b", sha256, size: bytes.length };
    expect(
      await keeper.answer(STANDBY_APPLY_ORDER, [
        { stream: STREAM, from: 1, through: 2, at: 2, changes: [change] },
      ]),
    ).toEqual({ ok: true, stream: STREAM, seq: 2 });
    const put = join(at, STANDBY_COPY, "tasks", "b");
    expect(await unsharedBytes(put)).toBe(0);
    expect(readFileSync(put).equals(bytes)).toBe(true);
  });

  it("stages a larger file at the home without cloning the watched source or raising a Mac watch notice", async () => {
    const dir = scratchDir("infinitary-standby-staged-");
    const watched = join(dir, "watched");
    const staging = join(dir, "staging");
    mkdirSync(watched, { recursive: true });
    mkdirSync(staging, { recursive: true });

    const heard: string[] = [];
    const watcher = watchFolder(watched, { recursive: true, persistent: false }, (_event, name) => {
      if (name) heard.push(name);
    });
    closers.push(() => watcher.close());
    await writtenAndHeard(join(watched, "ready"), () => heard.includes("ready"));

    const abs = join(watched, "recording.mp4");
    const large = Buffer.alloc(PACK_BYTES, "a recording\n");
    writeFileSync(abs, large);
    writeFileSync(join(watched, "settled"), "ok");
    await expect
      .poll(() => heard.includes("recording.mp4") && heard.includes("settled"), {
        timeout: 10_000,
      })
      .toBe(true);
    heard.length = 0;

    const unshared: number[] = [];
    const received = Buffer.alloc(large.length);
    const sender = new CopySender({
      ask: async (_channel, args) => {
        unshared.push(await unsharedBytes(abs));
        const [order] = args as [
          {
            piece: { offset: number; size: number };
            deflated: boolean;
            data: string;
          },
        ];
        const chunk = await unpackBytes(order);
        chunk.copy(received, order.piece.offset);
        return { kept: order.piece.offset + chunk.length >= order.piece.size ? 1 : 0 };
      },
      packs: true,
      dir: staging,
      crossed: () => {},
      stopped: () => false,
    });
    await sender.send({
      path: "tasks/recording.mp4",
      size: large.length,
      sha256: sha256Of(large),
      abs,
      database: false,
    });
    await sender.finish();

    // Flush the Mac watch stream after CopySender finished staging so any self-triggered event arrives first.
    writeFileSync(join(watched, "after"), "ok");
    await expect.poll(() => heard.includes("after"), { timeout: 10_000 }).toBe(true);

    expectBytesEqual(received, large);
    expect(unshared.length).toBeGreaterThan(0);
    expect(new Set(unshared)).toEqual(new Set([large.length]));
    expect(heard.filter((name) => name === "recording.mp4")).toEqual([]);
  });

  // Cloning a watched source file at either sending place (stream.ts fileChange
  // or copyPacks.ts CopySender) makes macOS FSEvents report the source file as
  // changed, starting an endless copy loop.
  it("one change to a large file leads to one copy and no more at both sending places", {
    timeout: 20_000,
  }, async () => {
    const userData = scratchDir("infinitary-standby-mac-home-");
    const outside = scratchDir("infinitary-standby-mac-outside-");
    const stagingDir = join(scratchDir("infinitary-standby-mac-staging-"), "standby-stream");
    const db = openDatabase(userData);
    closers.push(() => db.close());
    mkdirSync(join(userData, "crewmates", "t1"), { recursive: true });
    mkdirSync(join(userData, "devices"), { recursive: true });
    writeFileSync(join(userData, "devices", "devices.json"), "[]\n");

    const makeComputer = (id: string) => {
      const workDir = scratchDir(`infinitary-standby-mac-${id}-`);
      return {
        id,
        workDir,
        copy: join(workDir, STANDBY_DIR, STANDBY_COPY),
        keeper: new StandbyKeeper({ workDir, log: () => {} }),
      };
    };
    const one = makeComputer("one");
    const two = makeComputer("two");
    const computers = new Map([
      [one.id, one],
      [two.id, two],
    ]);

    let views: StandbyView[] = [];
    const appliedSha = new Map<string, string>();
    const s = new StandbyStream({
      userData,
      claudeDir: null,
      stagingDir,
      pagesDatabases: () => [{ path: "firstmate.db", connection: () => db }],
      ask: async (deviceId, channel, args) => {
        const there = computers.get(deviceId);
        if (!there) throw new Error(`unknown ${deviceId}`);
        const order = JSON.parse(JSON.stringify(args));
        const answer = await there.keeper.answer(channel as StandbyOrderChannel, order);
        if (channel === STANDBY_APPLY_ORDER) {
          const { changes } = order[0] as {
            changes: { kind: string; path: string; sha256?: string }[];
          };
          for (const change of changes)
            if (change.kind === "file" && change.sha256)
              appliedSha.set(`${deviceId}:${change.path}`, change.sha256);
        }
        return JSON.parse(JSON.stringify(answer));
      },
      inReach: (deviceId) => computers.has(deviceId),
      speaksCopy: (deviceId) => computers.has(deviceId),
      speaksPacks: () => true,
      onReach: () => () => {},
      emit: (next) => {
        views = next;
      },
      log: () => {},
      watchApart: false,
    });
    closers.push(() => s.dispose());
    const state = (id: string) => views.find((view) => view.deviceId === id)?.state;

    const ofFile = vi.spyOn(Endings.prototype, "ofFile");
    s.start();
    s.name(one.id, true);
    await expect.poll(() => state(one.id), { timeout: 10_000 }).toBe("in-sync");

    // Warm the recursive watch on crewmates/ so every later event is observed live.
    await writtenAndHeard(join(userData, "crewmates", "t1", "ready"), () =>
      existsSync(join(one.copy, "crewmates", "t1", "ready")),
    );
    await expect.poll(() => state(one.id), { timeout: 10_000 }).toBe("in-sync");

    // 1. Sending place in stream.ts (fileChange): one large file (> PIECE / 2 and >= PACK_BYTES).
    const v1 = Buffer.alloc(PACK_BYTES, "version-one-bytes\n");
    const v1Sha = sha256Of(v1);
    const v1Tmp = join(outside, "v1.bin");
    writeFileSync(v1Tmp, v1);
    const largePath = join(userData, "crewmates", "t1", "large.bin");
    ofFile.mockClear();
    renameSync(v1Tmp, largePath);

    const oneLarge = join(one.copy, "crewmates", "t1", "large.bin");
    await expect
      .poll(
        () =>
          appliedSha.get(`${one.id}:crewmates/t1/large.bin`) === v1Sha &&
          state(one.id) === "in-sync",
        { timeout: 10_000 },
      )
      .toBe(true);
    expectBytesEqual(readFileSync(oneLarge), v1);

    // Flush the Mac watch stream after stream.ts finished staging large.bin.
    writeFileSync(join(userData, "crewmates", "t1", "after-v1"), "ok");
    await expect
      .poll(
        () =>
          existsSync(join(one.copy, "crewmates", "t1", "after-v1")) && state(one.id) === "in-sync",
        { timeout: 10_000 },
      )
      .toBe(true);
    expect(ofFile).toHaveBeenCalledTimes(1);

    // 2. Sending place in copyPacks.ts (CopySender during fullCopy to a second computer).
    ofFile.mockClear();
    s.name(two.id, true);
    const twoLarge = join(two.copy, "crewmates", "t1", "large.bin");
    await expect
      .poll(() => existsSync(twoLarge) && state(two.id) === "in-sync", { timeout: 10_000 })
      .toBe(true);
    expectBytesEqual(readFileSync(twoLarge), v1);
    expect(recordDigest(two.copy)).toEqual(recordDigest(userData));

    // Flush the Mac watch stream after CopySender finished staging large.bin.
    writeFileSync(join(userData, "crewmates", "t1", "after-full"), "ok");
    await expect
      .poll(
        () =>
          existsSync(join(one.copy, "crewmates", "t1", "after-full")) &&
          existsSync(join(two.copy, "crewmates", "t1", "after-full")) &&
          state(one.id) === "in-sync" &&
          state(two.id) === "in-sync",
        { timeout: 10_000 },
      )
      .toBe(true);
    expect(ofFile).toHaveBeenCalledTimes(0);

    // 3. A later rewrite after the full copy arrives whole on both copies, once per copy.
    const v2 = Buffer.alloc(PACK_BYTES, "version-two-bytes\n");
    const v2Sha = sha256Of(v2);
    const v2Tmp = join(outside, "v2.bin");
    writeFileSync(v2Tmp, v2);
    ofFile.mockClear();
    renameSync(v2Tmp, largePath);

    await expect
      .poll(
        () =>
          appliedSha.get(`${one.id}:crewmates/t1/large.bin`) === v2Sha &&
          appliedSha.get(`${two.id}:crewmates/t1/large.bin`) === v2Sha &&
          state(one.id) === "in-sync" &&
          state(two.id) === "in-sync",
        { timeout: 10_000 },
      )
      .toBe(true);
    writeFileSync(join(userData, "crewmates", "t1", "after-v2"), "ok");
    await expect
      .poll(
        () =>
          existsSync(join(one.copy, "crewmates", "t1", "after-v2")) &&
          existsSync(join(two.copy, "crewmates", "t1", "after-v2")) &&
          state(one.id) === "in-sync" &&
          state(two.id) === "in-sync",
        { timeout: 10_000 },
      )
      .toBe(true);
    expect(ofFile).toHaveBeenCalledTimes(2);
    expectBytesEqual(readFileSync(oneLarge), v2);
    expectBytesEqual(readFileSync(twoLarge), v2);
    expect(recordDigest(one.copy)).toEqual(recordDigest(userData));
    expect(recordDigest(two.copy)).toEqual(recordDigest(userData));
  });

  // INF-18299: a takeover laid the copy out with Node's clone flag, so on a Mac it
  // needed the record's size again in free space.
  it("lays the copy out for a takeover as clones of the copy's own files", async () => {
    const dir = scratchDir("infinitary-standby-lay-");
    const copy = join(dir, "copy");
    mkdirSync(join(copy, "tasks"), { recursive: true });
    writeFileSync(join(copy, "firstmate.db"), bytes);
    writeFileSync(join(copy, "tasks", "a"), bytes);
    const files = join(dir, "files");

    const paths = await layCopy(copy, files);

    expect(paths.sort()).toEqual(["firstmate.db", "tasks/a"]);
    for (const path of paths) {
      const laid = join(files, ...path.split("/"));
      expect(await unsharedBytes(laid)).toBe(0);
      expect(readFileSync(laid).equals(bytes)).toBe(true);
    }
  });
});
