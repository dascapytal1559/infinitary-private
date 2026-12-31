import { readFileSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { LONGEST_PACKABLE, PACKING, packedPathOf } from "../../src/core/storage/packedSessions";
import { markCompressed } from "../../src/core/storage/savedDataCompatibility";

/** A task's sessions folder in a record, whose format marker says that conversations may stand compressed. */
const IN_RECORD = /^(.+)[\\/]crewmates[\\/][^\\/]+[\\/]sessions$/;

/** Leaves a conversation's file as a closed task's is a day on: compressed beside where it was, and only there, in a record marked for it. */
export function packSession(file: string): string {
  const [, userData] = IN_RECORD.exec(dirname(file)) ?? [];
  if (userData) markCompressed(userData, true);
  const { atime, mtime, mode } = statSync(file);
  const packed = packedPathOf(file);
  writeFileSync(packed, zstdCompressSync(readFileSync(file), PACKING), { mode: mode & 0o777 });
  utimesSync(packed, atime, mtime);
  unlinkSync(file);
  return packed;
}

/**
 * A few kilobytes that open as one byte more than any conversation the app
 * compresses: a Zstandard frame of one repeated letter (RFC 8878, 3.1.1.2.2),
 * which says nothing of its length.
 */
export function packedTooLong(): Buffer {
  const longestBlock = 128 * 1024;
  const repeated = (length: number, last: boolean) => {
    const block = Buffer.alloc(4, "a");
    block.writeUIntLE((length << 3) | (1 << 1) | (last ? 1 : 0), 0, 3);
    return block;
  };
  return Buffer.concat([
    // The magic number, a header with nothing optional in it, and a window of one block.
    Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x00, 7 << 3]),
    ...Array.from({ length: LONGEST_PACKABLE / longestBlock }, () => repeated(longestBlock, false)),
    repeated(1, true),
  ]);
}
