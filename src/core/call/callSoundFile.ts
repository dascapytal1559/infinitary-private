import type { FileHandle } from "node:fs/promises";
import { open } from "node:fs/promises";
import { VOICE_INPUT_RATE } from "./voiceSession";

/**
 * One call's sound as a WAV file (docs/live-voice/kept-sound.md): 16 kHz
 * 16-bit stereo, the captain on the left and the voice on the right, where a
 * sound's place in the file is its time in the call. `SoundWriter` places
 * each side's pieces on the call's clock and writes them about once a second.
 */

const FRAME_BYTES = 4;
export const WAV_HEAD_BYTES = 44;
const FRAMES_MS = VOICE_INPUT_RATE / 1_000;
/** A WAV's sizes are 32-bit, which 18 hours of this sound reaches. */
const MOST_FRAMES = Math.floor((0xffff_ffff - WAV_HEAD_BYTES) / FRAME_BYTES);

/** How often what has settled is written, which with `SETTLE_MS` is the most a crash loses. */
const WRITE_MS = 1_000;
/**
 * How long sound waits before it is written. A cut can still drop the voice's
 * last moment, and a burst after a stalled connection shows that the pieces
 * before it came late.
 */
const SETTLE_MS = 1_000;
/** Pieces of speech closer than this are one stretch: a mute leaves a longer gap. */
const STRETCH_GAP_FRAMES = 300 * FRAMES_MS;

export function wavHead(frames: number): Buffer {
  const head = Buffer.alloc(WAV_HEAD_BYTES);
  const bytes = frames * FRAME_BYTES;
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(WAV_HEAD_BYTES - 8 + bytes, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(2, 22);
  head.writeUInt32LE(VOICE_INPUT_RATE, 24);
  head.writeUInt32LE(VOICE_INPUT_RATE * FRAME_BYTES, 28);
  head.writeUInt16LE(FRAME_BYTES, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(bytes, 40);
  return head;
}

async function writeAll(file: FileHandle, bytes: Buffer, at: number): Promise<void> {
  let done = 0;
  while (done < bytes.length) {
    const { bytesWritten } = await file.write(bytes, done, bytes.length - done, at + done);
    // i18n-exempt: never shown; the call's line says its sound is incomplete
    if (bytesWritten === 0) throw new Error("nothing was written");
    done += bytesWritten;
  }
}

/**
 * Gives the file a crash or a failed write left a header that fits what it
 * holds. False when it holds no sound.
 */
export async function repairWav(path: string): Promise<boolean> {
  const file = await open(path, "r+");
  try {
    const { size } = await file.stat();
    const frames = Math.floor((size - WAV_HEAD_BYTES) / FRAME_BYTES);
    if (frames <= 0) return false;
    const head = Buffer.alloc(WAV_HEAD_BYTES);
    await file.read(head, 0, head.length, 0);
    if (head.equals(wavHead(frames)) && size === WAV_HEAD_BYTES + frames * FRAME_BYTES) return true;
    await file.truncate(WAV_HEAD_BYTES + frames * FRAME_BYTES);
    await writeAll(file, wavHead(frames), 0);
    return true;
  } finally {
    await file.close();
  }
}

/** Input samples on each side of one the low-pass below reads. */
const REACH = 16;
/** Just under the 8 kHz that 16 kHz can carry, in cycles per 24 kHz sample. */
const CUTOFF = 7_200 / 24_000;

/** The low-pass read at a place `offset` past an input sample, summing to one. */
function lowPass(offset: number): Float64Array {
  const taps = new Float64Array(2 * REACH + 1);
  let sum = 0;
  for (let i = 0; i < taps.length; i += 1) {
    const x = i - REACH - offset;
    const sinc = x === 0 ? 2 * CUTOFF : Math.sin(2 * Math.PI * CUTOFF * x) / (Math.PI * x);
    const window = 0.5 + 0.5 * Math.cos((Math.PI * x) / (REACH + 1));
    taps[i] = sinc * window;
    sum += taps[i] ?? 0;
  }
  return taps.map((tap) => tap / sum);
}

const WHOLE = lowPass(0);
const HALF = lowPass(0.5);

/**
 * The voice's speech from 24 to 16 kHz, piece by piece as one stream: every
 * new sample is one and a half old ones after the last. The low-pass keeps
 * what 16 kHz cannot carry from folding back as noise.
 */
export function downsampler(): (pcm: Buffer) => Buffer {
  let held = new Float64Array(REACH);
  /** The next new sample's place in `held`, in halves of an old sample. */
  let next = REACH * 2;
  return (pcm) => {
    const samples = new Float64Array(held.length + Math.floor(pcm.length / 2));
    samples.set(held);
    for (let i = 0; i + 1 < pcm.length; i += 2) samples[held.length + i / 2] = pcm.readInt16LE(i);
    const made: number[] = [];
    for (; Math.floor(next / 2) + REACH < samples.length; next += 3) {
      const from = Math.floor(next / 2) - REACH;
      const taps = next % 2 ? HALF : WHOLE;
      let value = 0;
      for (let i = 0; i < taps.length; i += 1) value += (taps[i] ?? 0) * (samples[from + i] ?? 0);
      made.push(Math.max(-0x8000, Math.min(0x7fff, Math.round(value))));
    }
    const past = Math.floor(next / 2) - REACH;
    held = samples.slice(past);
    next -= past * 2;
    const out = Buffer.alloc(made.length * 2);
    for (const [i, value] of made.entries()) out.writeInt16LE(value, i * 2);
    return out;
  };
}

/** Pieces of the captain's speech with no gap between them. */
type Stretch = {
  start: number;
  frames: number;
  /** Where the one before ends. */
  after: number;
  /** Some of it has its place in the file, so it can no longer move. */
  settled: boolean;
};

type Heard = {
  pcm: Buffer;
  frames: number;
  arrivedMs: number;
  stretch: Stretch;
  /** Its place in the stretch. */
  offset: number;
  /** Its place in the file, once settled. */
  at?: number;
  /** What of it went to the voice model, once it did. */
  sent?: Buffer;
};

type Placed = { side: 0 | 1; at: number; samples: Buffer };

const framesAt = (ms: number) => Math.max(0, Math.round(ms * FRAMES_MS));
const framesOf = (samples: Buffer) => Math.floor(samples.length / 2);

export type SoundWriterInput = {
  /** Milliseconds since the call started. */
  clock(): number;
  /** Makes the file, on the first sound to write. */
  open(): Promise<FileHandle>;
  /** A write failed: nothing more is written. */
  failed(error: unknown): void;
};

export class SoundWriter {
  /** The captain's pieces not settled yet, oldest first. */
  private hearing: Heard[] = [];
  /** Each piece until it is sent; one the call lets go of unsent is never written. */
  private readonly unsent = new WeakMap<Buffer, Heard>();
  private stretch: Stretch | undefined;
  /** The voice's speech not written yet, in the order it plays. */
  private playing: Placed[] = [];
  private reply:
    | { start: number; input: number; made: number; down: (pcm: Buffer) => Buffer }
    | undefined;
  private ready: Placed[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private file: FileHandle | undefined;
  private frames = 0;
  private writing: Promise<void> | undefined;
  private over = false;
  private broken = false;

  constructor(private readonly input: SoundWriterInput) {}

  /** The home has a piece of the captain's speech that ends now; it is written once `sent`. */
  heard(pcm: Buffer): void {
    if (this.over) return;
    this.begin();
    const arrivedMs = this.input.clock();
    const frames = framesOf(pcm);
    const end = framesAt(arrivedMs);
    let stretch = this.stretch;
    const until = stretch ? stretch.start + stretch.frames : 0;
    if (!stretch || end - frames - until > STRETCH_GAP_FRAMES) {
      stretch = { start: Math.max(until, end - frames), frames: 0, after: until, settled: false };
      this.stretch = stretch;
    } else if (!stretch.settled) {
      // Speech cannot come before it is said: a piece that comes early for
      // its place shows the stretch started earlier.
      const start = Math.min(stretch.start, end - frames - stretch.frames);
      stretch.start = Math.max(stretch.after, start);
    }
    const piece: Heard = { pcm, frames, arrivedMs, stretch, offset: stretch.frames };
    stretch.frames += frames;
    this.hearing.push(piece);
    this.unsent.set(pcm, piece);
  }

  /**
   * The piece went to the voice model, all but its first `leftOut` bytes. One
   * sent again, to a new session, is already here.
   */
  sent(pcm: Buffer, leftOut = 0): void {
    const piece = this.unsent.get(pcm);
    if (!piece || this.over) return;
    this.unsent.delete(pcm);
    piece.sent = pcm.subarray(leftOut);
    this.place(piece);
  }

  /** Readies what was sent of a piece whose place in the file is known. */
  private place({ at, sent, pcm }: Heard): void {
    if (at === undefined || !sent) return;
    this.ready.push({ side: 0, at: at + framesOf(pcm) - framesOf(sent), samples: sent });
  }

  /** The voice's speech, which plays now or right after what is still playing. */
  said(pcm: Buffer): void {
    if (this.over) return;
    this.begin();
    const now = framesAt(this.input.clock());
    let reply = this.reply;
    if (!reply || now > reply.start + Math.floor((reply.input * 2) / 3)) {
      reply = { start: now, input: 0, made: 0, down: downsampler() };
      this.reply = reply;
    }
    const samples = reply.down(pcm);
    reply.input += framesOf(pcm);
    if (samples.length > 0) this.playing.push({ side: 1, at: reply.start + reply.made, samples });
    reply.made += framesOf(samples);
  }

  /** The captain cut the voice: what had not played yet never does. */
  cut(): void {
    this.playing = this.before(this.playing, framesAt(this.input.clock()));
    this.reply = undefined;
  }

  /** Writes what is left, to the call's whole length. True when all of it is in the file. */
  async close(): Promise<boolean> {
    if (this.over) return false;
    const length = framesAt(this.input.clock());
    this.settle(Number.POSITIVE_INFINITY);
    this.end();
    const rest = this.before(this.ready.splice(0), length);
    await this.writing;
    if (rest.length > 0 || this.file) await this.write(rest, length, true);
    await this.shut();
    return !this.broken;
  }

  /** Lets go of the file with nothing more written. */
  async stop(): Promise<void> {
    this.end();
    this.ready = [];
    await this.writing;
    await this.shut();
  }

  /** Whether a file was made. */
  get made(): boolean {
    return this.file !== undefined || this.frames > 0;
  }

  private begin(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), WRITE_MS);
    this.timer.unref?.();
  }

  private end(): void {
    this.over = true;
    clearInterval(this.timer);
    this.hearing = [];
    this.playing = [];
  }

  private tick(): void {
    const untilMs = this.input.clock() - SETTLE_MS;
    this.settle(untilMs);
    if (this.writing || (this.ready.length === 0 && !this.file)) return;
    this.writing = this.write(this.ready.splice(0), framesAt(untilMs)).finally(() => {
      this.writing = undefined;
    });
  }

  /** Gives what came by `untilMs` its place in the file. */
  private settle(untilMs: number): void {
    while (this.hearing[0] && this.hearing[0].arrivedMs <= untilMs) {
      const piece = this.hearing.shift() as Heard;
      piece.stretch.settled = true;
      piece.at = piece.stretch.start + piece.offset;
      this.place(piece);
    }
    const until = Number.isFinite(untilMs) ? framesAt(untilMs) : untilMs;
    const played = this.before(this.playing, until);
    this.playing = this.playing.flatMap((piece) => {
      const kept = Math.max(0, until - piece.at);
      if (kept >= framesOf(piece.samples)) return [];
      return [{ ...piece, at: piece.at + kept, samples: piece.samples.subarray(kept * 2) }];
    });
    this.ready.push(...played);
  }

  /** What of `pieces` lies before `frame`. */
  private before(pieces: Placed[], frame: number): Placed[] {
    return pieces.flatMap((piece) => {
      const kept = Math.min(framesOf(piece.samples), frame - piece.at);
      return kept > 0 ? [{ ...piece, samples: piece.samples.subarray(0, kept * 2) }] : [];
    });
  }

  /** Writes `pieces` where they belong and leaves the file at least `length` long, or just that at the `last`. */
  private async write(pieces: Placed[], length: number, last = false): Promise<void> {
    if (this.broken) return;
    try {
      // i18n-exempt: never shown; the call's line says its sound is incomplete
      if (length > MOST_FRAMES) throw new Error("longer than a WAV file holds");
      this.file ??= await this.input.open();
      const file = this.file;
      for (const block of blocks(pieces)) await this.overlay(file, block);
      const frames = last ? length : Math.max(length, this.frames);
      if (frames !== this.frames) {
        // The gap a mute or a quiet stretch leaves reads as zeros, which is silence.
        await file.truncate(WAV_HEAD_BYTES + frames * FRAME_BYTES);
        this.frames = frames;
      }
      await writeAll(file, wavHead(this.frames), 0);
    } catch (error) {
      this.broken = true;
      this.end();
      this.ready = [];
      await this.shut();
      this.input.failed(error);
    }
  }

  /** Writes one block's pieces over what the file already holds there, such as the other side. */
  private async overlay(
    file: FileHandle,
    block: { from: number; to: number; pieces: Placed[] },
  ): Promise<void> {
    const bytes = Buffer.alloc((block.to - block.from) * FRAME_BYTES);
    const at = WAV_HEAD_BYTES + block.from * FRAME_BYTES;
    if (block.from < this.frames) await file.read(bytes, 0, bytes.length, at);
    for (const { side, at: start, samples } of block.pieces)
      for (let i = 0; i < framesOf(samples); i += 1)
        bytes.writeInt16LE(
          samples.readInt16LE(i * 2),
          (start - block.from + i) * FRAME_BYTES + side * 2,
        );
    await writeAll(file, bytes, at);
    this.frames = Math.max(this.frames, block.to);
  }

  private async shut(): Promise<void> {
    const file = this.file;
    this.file = undefined;
    await file?.close().catch(() => {
      this.broken = true;
    });
  }
}

/** The pieces grouped where they touch, so a piece sent late rewrites only its own moment. */
function blocks(pieces: Placed[]): { from: number; to: number; pieces: Placed[] }[] {
  const made: { from: number; to: number; pieces: Placed[] }[] = [];
  for (const piece of [...pieces].sort((a, b) => a.at - b.at)) {
    const to = piece.at + framesOf(piece.samples);
    const last = made.at(-1);
    if (last && piece.at <= last.to) {
      last.pieces.push(piece);
      last.to = Math.max(last.to, to);
    } else made.push({ from: piece.at, to, pieces: [piece] });
  }
  return made;
}
