import { type FileHandle, mkdir, open, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { KeptCall } from "@shared/callWords";
import { CARD_FILE_PIECE_BYTES, type CardFilePiece } from "@shared/cardFiles";
import { removePastRefusals } from "../removePastRefusals";
import { ownInterval, type Repeat } from "../restClock";
import {
  callSoundRows,
  keepCallSound,
  keepCallSoundWhole,
  removeCallSound,
} from "../storage/callSoundsTable";
import { callHasWords } from "../storage/callWordsTable";
import type { AppDatabase } from "../storage/db";
import { sha256OfFile } from "../tasks/handoverFiles";
import { repairWav, SoundWriter } from "./callSoundFile";

/**
 * Keeps each call's sound on the first mate's computer while the person has
 * it switched on (docs/live-voice/kept-sound.md): one file per call beside
 * its words, for `SOUND_KEEP_MS`. It holds only what the home received and
 * sent to the voice model, and what that model said until the captain cut
 * it. Nothing here ends or slows a call, and a log gets only a failure's code.
 */

export const SOUND_KEEP_MS = 30 * 24 * 60 * 60_000;
const SWEEP_MS = 60 * 60_000;

/** A call's own id, which is all a file is ever named after. */
const SOUND_FILE = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.wav$/;

/** One call's sound as it goes. */
export type CallSoundRecorder = Pick<SoundWriter, "heard" | "sent" | "said" | "cut"> & {
  close(): Promise<void>;
};

export const NO_SOUND: CallSoundRecorder = {
  heard: () => {},
  sent: () => {},
  said: () => {},
  cut: () => {},
  close: async () => {},
};

type SoundLine = NonNullable<KeptCall["sound"]>;

export class CallSounds {
  /** The calls going on, each with what stops it keeping sound. */
  private readonly going = new Map<string, () => Promise<void>>();
  /** Each file's hash with the size and time it was read at, since a player asks many pieces of one. */
  private readonly hashes = new Map<string, { of: string; sha256: Promise<string> }>();
  private stopSweeps: (() => void) | undefined;

  constructor(
    private readonly options: {
      db: AppDatabase;
      /** `AppPaths.callsDir`. */
      dir: string;
      /** Whether the person switched keeping sound on. */
      on(): boolean;
      /** A call's sound can be played, stopped being complete or went. */
      changed(): void;
      every?: Repeat;
      /** Opens a new file; a test's stands in for a disk that fails. */
      create?: (path: string) => Promise<FileHandle>;
    },
  ) {}

  /** Repairs what the last run left and starts removing sound as it passes its time. */
  start(): void {
    this.stopSweeps ??= (this.options.every ?? ownInterval)(SWEEP_MS, () => void this.sweep());
    void this.sweep();
  }

  stop(): void {
    this.stopSweeps?.();
    this.stopSweeps = undefined;
  }

  /** The recorder of a call that starts now, when the switch is on; `switchedOff` ends it early. */
  record(callId: string, startedAt: number): CallSoundRecorder {
    if (!this.options.on() || !isCallId(callId)) return NO_SOUND;
    const { db } = this.options;
    const writer = new SoundWriter({
      clock: () => Date.now() - startedAt,
      open: async () => {
        keepCallSound(db, callId, startedAt);
        await mkdir(this.options.dir, { recursive: true, mode: 0o700 });
        return (this.options.create ?? createNew)(this.pathOf(callId));
      },
      failed: (error) => {
        warn("saved", error);
        void this.leaveCut(callId);
      },
    });
    this.going.set(callId, () => writer.stop());
    return {
      heard: (pcm) => writer.heard(pcm),
      sent: (pcm, leftOut) => writer.sent(pcm, leftOut),
      said: (pcm) => writer.said(pcm),
      cut: () => writer.cut(),
      close: async () => {
        const whole = await writer.close();
        // Deleted while it went: the file is gone or going.
        if (!this.going.delete(callId)) return;
        try {
          // No line in Conversation could play or delete it.
          if (!callHasWords(db, callId)) await this.remove(callId);
          else if (whole && writer.made) keepCallSoundWhole(db, callId);
        } catch (error) {
          warn("finished", error);
        }
        this.options.changed();
      },
    };
  }

  /**
   * The person switched keeping sound off. A call going on keeps what its
   * file holds so far, as incomplete, and no more, even if they switch it on
   * again. It stays in `going`, so its line waits for the call's end.
   */
  async switchedOff(): Promise<void> {
    await Promise.all([...this.going.values()].map((stop) => stop()));
  }

  /** What each listed call's line says of its sound; a call still going says nothing yet. */
  async lines(): Promise<Map<string, SoundLine>> {
    const rows = callSoundRows(this.options.db).filter((row) => !this.going.has(row.callId));
    if (rows.length === 0) return new Map();
    const names = new Set(await readdir(this.options.dir).catch(() => [] as string[]));
    return new Map(
      rows.map((row) => [
        row.callId,
        { plays: names.has(`${row.callId}.wav`), incomplete: !row.whole },
      ]),
    );
  }

  /** A piece of a call's sound, for the file viewer and Save. */
  async piece(callId: string, offset: number): Promise<CardFilePiece> {
    const row = isCallId(callId)
      ? callSoundRows(this.options.db).find((one) => one.callId === callId)
      : undefined;
    // i18n-exempt: the window reads a refused piece as the viewer's own words
    if (!row || this.going.has(callId)) throw new Error("That call has no sound to play.");
    const path = this.pathOf(callId);
    const file = await open(path, "r");
    try {
      const { size, mtimeMs } = await file.stat();
      const sha256 = await this.hashOf(callId, path, `${size}/${mtimeMs}`);
      const data = Buffer.alloc(Math.max(0, Math.min(CARD_FILE_PIECE_BYTES, size - offset)));
      await file.read(data, 0, data.length, offset);
      return {
        name: fileName(row.startedAt),
        bytes: size,
        sha256,
        offset,
        data: data.toString("base64"),
      };
    } finally {
      await file.close();
    }
  }

  /** Removes one call's sound, whose recorder writes no more; throws when its file stays. */
  async delete(callId: string): Promise<void> {
    if (!isCallId(callId)) return;
    const stop = this.going.get(callId);
    this.going.delete(callId);
    await stop?.();
    await this.remove(callId);
    this.options.changed();
  }

  /** Removes every call's sound; the answer is what refused removal. */
  async purge(): Promise<unknown[]> {
    const stops = [...this.going.values()];
    this.going.clear();
    await Promise.all(stops.map((stop) => stop()));
    this.hashes.clear();
    const refusals = await removePastRefusals(this.options.dir);
    const left = new Set(await readdir(this.options.dir).catch(() => [] as string[]));
    for (const { callId } of callSoundRows(this.options.db))
      if (!left.has(`${callId}.wav`)) removeCallSound(this.options.db, callId);
    this.options.changed();
    return refusals;
  }

  /**
   * Removes sound past its time and sound with no words left to play it
   * from, and gives a file a crash cut short a header that fits it.
   */
  async sweep(): Promise<void> {
    try {
      const { db } = this.options;
      const rows = new Map(callSoundRows(db).map((row) => [row.callId, row]));
      const files = (await readdir(this.options.dir).catch(() => [] as string[])).flatMap(
        (name) => SOUND_FILE.exec(name)?.[1] ?? [],
      );
      const since = Date.now() - SOUND_KEEP_MS;
      let changed = false;
      for (const callId of new Set([...rows.keys(), ...files])) {
        if (this.going.has(callId)) continue;
        const row = rows.get(callId);
        try {
          if (!row || row.startedAt <= since || !callHasWords(db, callId)) {
            await this.remove(callId);
            changed = true;
          } else if (!row.whole && files.includes(callId)) await this.leaveCut(callId);
        } catch (error) {
          warn("cleared", error);
        }
      }
      if (changed) this.options.changed();
    } catch (error) {
      warn("cleared", error);
    }
  }

  /** Leaves a file cut short playable, or none when it holds no sound. */
  private async leaveCut(callId: string): Promise<void> {
    const path = this.pathOf(callId);
    try {
      if (!(await repairWav(path))) await rm(path, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") warn("repaired", error);
    }
  }

  private async remove(callId: string): Promise<void> {
    this.hashes.delete(callId);
    await rm(this.pathOf(callId), { force: true });
    removeCallSound(this.options.db, callId);
  }

  private hashOf(callId: string, path: string, of: string): Promise<string> {
    const kept = this.hashes.get(callId);
    if (kept?.of === of) return kept.sha256;
    const sha256 = sha256OfFile(path);
    this.hashes.set(callId, { of, sha256 });
    sha256.catch(() => this.hashes.delete(callId));
    return sha256;
  }

  private pathOf(callId: string): string {
    return join(this.options.dir, `${callId}.wav`);
  }
}

/** Whether a file may be named after it: a window names the call, and a path is made of it. */
const isCallId = (callId: string) => SOUND_FILE.test(`${callId}.wav`);

const createNew = (path: string) => open(path, "wx+", 0o600);

/** The name Downloads gives it: when the call started, on the first mate's computer's own clock. */
function fileName(startedAt: number): string {
  const at = new Date(startedAt);
  const two = (part: number) => String(part).padStart(2, "0");
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  // i18n-exempt: a file's name
  return `Call ${day} ${two(at.getHours())}.${two(at.getMinutes())}.wav`;
}

function warn(what: string, error: unknown): void {
  const code = (error as { code?: unknown }).code;
  console.warn(`call sound was not ${what} (${typeof code === "string" ? code : "unknown"})`);
}
