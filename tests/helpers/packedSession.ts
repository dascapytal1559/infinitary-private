import { readFileSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { zstdCompressSync } from "node:zlib";
import { PACKING, packedPathOf } from "../../src/core/storage/packedSessions";

/** Leaves a conversation's file as a closed task's is a day on: compressed beside where it was, and only there. */
export function packSession(file: string): string {
  const { atime, mtime, mode } = statSync(file);
  const packed = packedPathOf(file);
  writeFileSync(packed, zstdCompressSync(readFileSync(file), PACKING), { mode: mode & 0o777 });
  utimesSync(packed, atime, mtime);
  unlinkSync(file);
  return packed;
}
