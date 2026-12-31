import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { constants, zstdCompress, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { packedTooLong, packSession } from "../../../tests/helpers/packedSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  followForm,
  fullerFormAhead,
  LONGEST_PACKED,
  openable,
  PACKING,
  packedPathOf,
  plainPathsIn,
  standingForm,
  unpackSessionsAhead,
} from "./packedSessions";
import { jsonlFilesIn, sessionDialectAt, sessionFilesIn, sessionLength } from "./sessionReader";

/**
 * INF-1547: every word of every conversation is
 * kept in less of the disk, and every reader opens a file in either form.
 */

/** The bytes handed to Node to decompress on the thread that asks. */
const decompressed = vi.hoisted(() => ({ bytes: 0 }));

vi.mock("node:zlib", async (load) => {
  const actual = await load<typeof import("node:zlib")>();
  const zstdDecompressSync: typeof actual.zstdDecompressSync = (bytes, options) => {
    decompressed.bytes += Buffer.byteLength(bytes);
    return actual.zstdDecompressSync(bytes, options);
  };
  return { ...actual, zstdDecompressSync };
});

/** The file whose every look fails, whether the next write lands as other bytes, and the most one read of an open file answers, as a disk with a fault or a slow share does. */
const faulty = vi.hoisted(() => {
  const at = {
    path: "",
    write: false,
    atOnce: Number.POSITIVE_INFINITY,
    landed<Bytes>(bytes: Bytes) {
      const other = at.write && Buffer.isBuffer(bytes);
      at.write = false;
      return other ? Buffer.from(bytes).fill("another", 900, 907) : bytes;
    },
  };
  return at;
});

vi.mock("node:fs", async (load) => {
  const actual = await load<typeof import("node:fs")>();
  const seen = <Asked extends unknown[], Facts>(look: (...asked: Asked) => Facts) =>
    ((...asked: Asked) => {
      if (faulty.path && asked[0] === faulty.path)
        throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
      return look(...asked);
    }) as typeof look;
  const writeFileSync: typeof actual.writeFileSync = (path, bytes, options) =>
    actual.writeFileSync(path, faulty.landed(bytes), options);
  return {
    ...actual,
    writeFileSync,
    lstatSync: seen(actual.lstatSync),
    statSync: seen(actual.statSync),
  };
});

vi.mock("node:fs/promises", async (load) => {
  const actual = await load<typeof import("node:fs/promises")>();
  const writeFile: typeof actual.writeFile = (path, bytes, options) =>
    actual.writeFile(path, faulty.landed(bytes), options);
  const open: typeof actual.open = async (...asked) => {
    const file = await actual.open(...asked);
    const read = file.read.bind(file) as (...asked: unknown[]) => Promise<unknown>;
    const some = (bytes: Buffer, at: number, length: number, from: number) =>
      read(bytes, at, Math.min(length, faulty.atOnce), from);
    return Object.assign(file, { read: some });
  };
  return { ...actual, open, writeFile };
});

beforeEach(() => {
  decompressed.bytes = 0;
  Object.assign(faulty, { path: "", write: false, atOnce: Number.POSITIVE_INFINITY });
});

const RECORDED = join(
  import.meta.dirname,
  "../../../tests/fixtures/replay/handoff-approval/crewmates/8c300001/sessions",
);
const NAME = "8c300001-235a-429d-a3ec-f812f73b4e00.jsonl";
const words = readFileSync(join(RECORDED, NAME));

/** A closed task's sessions folder holding a recorded conversation and its sidecar, written days ago. */
function closedSessions() {
  const dir = join(scratchDir("packed-sessions-"), "sessions");
  mkdirSync(dir);
  for (const name of readdirSync(RECORDED)) {
    copyFileSync(join(RECORDED, name), join(dir, name));
    chmodSync(join(dir, name), 0o600);
    utimesSync(join(dir, name), 1_744_016_500, 1_744_016_500);
  }
  return { dir, file: join(dir, NAME) };
}

describe("a closed task's compressed conversation", () => {
  it("is a standard file of the same bytes that Node's own reader opens with a 128 MB window", () => {
    const { file } = closedSessions();
    const packed = packSession(file);
    expect(basename(packed)).toBe(`${NAME}.zst`);
    expect(statSync(packed).size).toBeLessThan(words.length / 2);
    const read = zstdDecompressSync(readFileSync(packed), {
      params: { [constants.ZSTD_d_windowLogMax]: 27 },
    });
    expect(read.equals(words)).toBe(true);
  });

  it.each([
    ["listed", (dir: string) => Promise.resolve(void jsonlFilesIn(dir))],
    ["read ahead", unpackSessionsAhead],
  ])("comes back as it was when its folder is %s, dates and rights included", async (_, read) => {
    const { dir, file } = closedSessions();
    const names = readdirSync(dir).sort();
    for (const path of plainPathsIn(dir)) packSession(path);
    await read(dir);
    expect(readdirSync(dir).sort()).toEqual(names);
    expect(readFileSync(file).equals(words)).toBe(true);
    const { mtimeMs, mode } = statSync(file);
    expect({ mtimeMs, mode: mode & 0o777 }).toEqual({ mtimeMs: 1_744_016_500_000, mode: 0o600 });
    // Its sidecar is still told from the conversation.
    expect(sessionFilesIn(dir)).toEqual([file]);
  });

  it("is named by its plain path in a pass over many tasks, which writes nothing", () => {
    const { dir, file } = closedSessions();
    packSession(file);
    const names = readdirSync(dir);
    expect(plainPathsIn(dir)).toContain(file);
    expect(readdirSync(dir)).toEqual(names);
  });

  it("never replaces the plain file a reopened task went on in", async () => {
    const { dir, file } = closedSessions();
    packSession(file);
    const more = `${words.toString("utf8")}{"type":"user","message":{"role":"user","content":"One more thing."}}\n`;
    writeFileSync(file, more);
    expect(jsonlFilesIn(dir)).toContain(file);
    await unpackSessionsAhead(dir);
    expect(readFileSync(file, "utf8")).toBe(more);
  });

  // The packed one lacks what a reopened task wrote since, so a failed look at the plain one never lets it stand in.
  it("never stands in for a plain file that cannot be looked at", async () => {
    const { dir, file } = closedSessions();
    const packed = packSession(file);
    const more = `${words.toString("utf8")}{"type":"user","message":{"role":"user","content":"One more thing."}}\n`;
    writeFileSync(file, more);
    faulty.path = file;
    expect(() => openable(file)).toThrow("EIO");
    expect(() => jsonlFilesIn(dir)).toThrow("EIO");
    expect(() => standingForm(file)).toThrow("EIO");
    await expect(unpackSessionsAhead(dir)).rejects.toThrow("EIO");
    faulty.path = "";
    expect(readFileSync(file, "utf8")).toBe(more);
    expect(existsSync(packed)).toBe(true);
  });

  it("is written back once for readers that ask at the same time, one that cannot wait among them", async () => {
    const { dir, file } = closedSessions();
    const names = readdirSync(dir).sort();
    packSession(file);
    const reading = Promise.all([unpackSessionsAhead(dir), unpackSessionsAhead(dir)]);
    expect(jsonlFilesIn(dir)).toContain(file);
    await reading;
    expect(readdirSync(dir).sort()).toEqual(names);
    expect(readFileSync(file).equals(words)).toBe(true);
  });

  // A copy of a task's record never reads or writes through a link.
  it.each([
    ["listed", (dir: string) => Promise.resolve(void jsonlFilesIn(dir))],
    ["read ahead", unpackSessionsAhead],
  ])("reached through a link stays as it is when its folder is %s", async (_, read) => {
    const other = closedSessions();
    const packed = packSession(other.file);
    const names = readdirSync(other.dir);
    const own = closedSessions();
    symlinkSync(packed, packedPathOf(join(own.dir, "linked.jsonl")));
    packSession(own.file);
    symlinkSync(join(other.dir, "missing"), own.file);
    const linked = join(scratchDir("packed-link-"), "sessions");
    symlinkSync(other.dir, linked);
    const task = join(scratchDir("packed-link-"), "task");
    symlinkSync(dirname(other.dir), task);
    const all = join(scratchDir("packed-link-"), "crewmates");
    symlinkSync(dirname(dirname(other.dir)), all);
    const inAll = join(all, basename(dirname(other.dir)), "sessions");
    const before = readdirSync(own.dir);

    await read(own.dir);
    await read(linked);
    await read(join(task, "sessions"));
    await read(inAll);
    expect(openable(join(linked, NAME))).toBe(false);
    expect(openable(join(task, "sessions", NAME))).toBe(false);
    expect(openable(join(inAll, NAME))).toBe(false);

    expect(readdirSync(own.dir)).toEqual(before);
    expect(readdirSync(other.dir)).toEqual(names);
  });

  it("tells how long its plain file is, at every length a frame's header writes another way", async () => {
    const dir = scratchDir("packed-length-");
    const packed = packedPathOf(join(dir, NAME));
    for (const length of [0, 200, 300, 70_000, words.length]) {
      writeFileSync(packed, zstdCompressSync(words.subarray(0, length), PACKING));
      expect(sessionLength(packed)).toBe(length);
      // Without the length, as a program that compresses a stream leaves it.
      writeFileSync(packed, await promisify(zstdCompress)(words.subarray(0, length), PACKING));
      expect(sessionLength(packed)).toBe(length);
    }
  });

  // Replay and Observe tell who wrote a conversation on the app's own thread.
  it("is told by a first line of any length, its file decompressed once past its first piece", () => {
    const { file } = closedSessions();
    // A first message with a picture, whose bytes hardly compress.
    const picture = Buffer.concat(
      Array.from({ length: 16_384 }, (_, at) => createHash("sha512").update(`${at}`).digest()),
    ).toString("base64");
    const source = { type: "base64", media_type: "image/png", data: picture };
    const message = { role: "user", content: [{ type: "image", source }] };
    const first = { type: "user", sessionId: NAME.slice(0, -6), message };
    writeFileSync(file, `${JSON.stringify(first)}\n${words.toString("utf8")}`);
    expect(sessionDialectAt(file)).toBe("claude");
    const packed = packSession(file);
    const { size } = statSync(packed);
    expect(size).toBeGreaterThan(1024 * 1024);
    expect(sessionDialectAt(packed)).toBe("claude");
    expect(decompressed.bytes).toBeLessThan(size * 1.1);
  });

  it("has no length when it says it opens as more than any the app compresses, or is itself longer", () => {
    const { file } = closedSessions();
    const packed = packSession(file);
    const claims = Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0xe0, ...Array(8).fill(0)]);
    claims.writeBigUInt64LE(2n ** 40n, 5);
    writeFileSync(packed, claims);
    expect(sessionLength(packed)).toBe(0);
    writeFileSync(packed, zstdCompressSync(words, PACKING));
    truncateSync(packed, LONGEST_PACKED + 1);
    expect(sessionLength(packed)).toBe(0);
  });

  // A copy of the record carries every other file under its own name.
  it("is the only file followed into another form", () => {
    const { dir, file } = closedSessions();
    const gone = { path: `crewmates/forecast/sessions/${NAME}`, abs: file };
    const packed = packSession(file);
    for (const place of [
      "crewmates/forecast/evidence",
      "crewmates/forecast/sessions/old",
      "kept",
    ]) {
      const other = { path: `${place}/${NAME}`, abs: file };
      expect(followForm(other)).toBe(false);
      expect(other).toEqual({ path: `${place}/${NAME}`, abs: join(dir, NAME) });
    }
    expect(followForm(gone)).toBe(true);
    expect(gone).toEqual({ path: `crewmates/forecast/sessions/${NAME}.zst`, abs: packed });
  });

  // A small file can open as more than memory holds.
  it.each([
    ["opens as", (packed: string) => writeFileSync(packed, packedTooLong()), /larger than/],
    ["is itself", (packed: string) => truncateSync(packed, LONGEST_PACKED + 1), /is longer than/],
  ])("stays as it is when it %s more than any the app compresses", async (_, grow, refusal) => {
    const { dir, file } = closedSessions();
    const packed = packSession(file);
    grow(packed);
    const { size } = statSync(packed);
    expect(() => jsonlFilesIn(dir)).toThrow(refusal);
    await expect(unpackSessionsAhead(dir)).rejects.toThrow(refusal);
    expect(existsSync(file)).toBe(false);
    expect(statSync(packed).size).toBe(size);
    expect(readdirSync(dir).filter((name) => name.endsWith(".part"))).toEqual([]);
  });

  // The compressed one goes once the plain one has its name, so what the disk then holds is all there is.
  it.each([
    ["opened", async (_: string, file: string) => void openable(file)],
    ["read ahead", unpackSessionsAhead],
  ])(
    "stays when it is %s and its plain file lands on the disk as other bytes, and comes back the next time",
    async (_, read) => {
      const { dir, file } = closedSessions();
      const packed = packSession(file);
      const names = readdirSync(dir);
      faulty.write = true;
      await expect(read(dir, file)).rejects.toThrow("does not read back");
      expect(readdirSync(dir)).toEqual(names);
      await read(dir, file);
      expect(readFileSync(file).equals(words)).toBe(true);
      expect(existsSync(packed)).toBe(false);
    },
  );

  // A system may answer a read with fewer bytes than it was asked for.
  it("holds every word of a plain file read in pieces, and of none that ends as it is read", async () => {
    const { file } = closedSessions();
    writeFileSync(file, words.subarray(0, 900));
    faulty.atOnce = 100;
    expect(await fullerFormAhead(file, words)).toBe("packed");
    writeFileSync(file, Buffer.concat([words.subarray(0, 899), Buffer.from("?")]));
    expect(await fullerFormAhead(file, words)).toBeNull();
    faulty.atOnce = 0;
    // Bytes that were never read are zeros, and must not stand for a file of them.
    await expect(fullerFormAhead(file, Buffer.alloc(1000))).rejects.toThrow("ended before");
  });

  it("stays on the disk, with no plain file beside it, when it cannot be read back", () => {
    const { dir, file } = closedSessions();
    const packed = packSession(file);
    const damaged = readFileSync(packed);
    damaged.writeUInt8(damaged.readUInt8(damaged.length - 9) ^ 1, damaged.length - 9);
    writeFileSync(packed, damaged);
    expect(() => jsonlFilesIn(dir)).toThrow();
    expect(existsSync(file)).toBe(false);
    expect(readFileSync(packed).equals(damaged)).toBe(true);
  });
});
