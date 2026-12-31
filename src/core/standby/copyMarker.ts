import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isRecordPacked } from "../storage/packedSessions";
import { FORMAT_FILE, saysCompressed } from "../storage/savedDataCompatibility";
import type { CopyFile } from "./copyPacks";
import type { Endings, Known } from "./known";

/** What a copy whose marker is not known holds: no file's hash, so it equals no marker and is not the lack of one. */
const UNKNOWN: Known = { size: 0, sha256: "" };

/**
 * The record's format marker, as a standby copy may hold it. A build that
 * reads no compressed conversation may be the one that takes over from a copy,
 * at any moment, so a copy never holds a compressed conversation without a
 * marker that keeps such a build out: the marker crosses before the first one,
 * and one that no longer keeps a build out crosses only in a full copy, put in
 * place at once with every conversation as it stands.
 */
export class CopyMarker {
  constructor(
    private readonly userData: string,
    private readonly endings: Endings,
  ) {}

  /** The marker as it stands, null for none, and whether it keeps out a build that reads no compressed conversation. */
  private async read(): Promise<{ data: Buffer; known: Known; guards: boolean } | null> {
    let data: Buffer;
    try {
      data = await readFile(join(this.userData, FORMAT_FILE));
    } catch (caught) {
      if ((caught as NodeJS.ErrnoException).code !== "ENOENT") throw caught;
      return null;
    }
    return { data, known: this.endings.of(data), guards: saysCompressed(data.toString("utf8")) };
  }

  /** The marker a copy needs for a compressed conversation; one the record itself lacks fails the order. */
  async guard(): Promise<{ data: Buffer; known: Known }> {
    const marker = await this.read();
    if (!marker?.guards)
      throw new Error("a compressed conversation is carried only with the marker that says so");
    return marker;
  }

  /**
   * Forgets what a copy that was away was `sent` of the marker and of every
   * compressed conversation. A restore on its own computer takes them all away
   * (docs/saved-data/compressed-conversations.md, "Going back to an older
   * version"), and one still taken for sent would never cross again, though
   * the plain file it stands for goes.
   */
  doubt(sent: Map<string, Known>): void {
    for (const path of sent.keys()) if (isRecordPacked(path)) sent.delete(path);
    sent.set(FORMAT_FILE, UNKNOWN);
  }

  /** Whether the marker keeps no build out and is not the one a copy that was `sent` these holds. */
  async lowered(sent: ReadonlyMap<string, Known>): Promise<boolean> {
    const marker = await this.read();
    return !marker?.guards && marker?.known.sha256 !== sent.get(FORMAT_FILE)?.sha256;
  }

  /** Fails a full copy that holds a compressed conversation and not the marker as it stands now. */
  async standsIn(files: readonly CopyFile[]): Promise<void> {
    if (!files.some(({ path }) => isRecordPacked(path))) return;
    const { known } = await this.guard();
    if (files.find(({ path }) => path === FORMAT_FILE)?.sha256 !== known.sha256)
      throw new Error("the record's format marker changed under this full copy");
  }
}
