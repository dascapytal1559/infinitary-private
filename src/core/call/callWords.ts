import type { KeptCall, KeptCallPiece } from "@shared/callWords";
import {
  type CallWordRow,
  emptyWriteAheadLog,
  keepCallLength,
  keepCallWord,
  keptCallPieces,
  keptCalls,
  removeCall,
  removeCallWord,
  removeEveryCall,
} from "../storage/callWordsTable";
import type { AppDatabase } from "../storage/db";
import type { CallTurnEvent, CallTurns } from "./callTurns";

/**
 * Keeps both sides' words of every call (docs/live-voice/kept-words.md),
 * piece by piece as the call goes, so a quit loses only what is being said.
 * The words never go to a log or a trace, a failed write's error included.
 */

/** One call's writer, fed each event the call's turns took. */
export type CallRecorder = {
  /** `turns` has taken `event` and `changed` names the turns it changed. */
  take(event: CallTurnEvent, turns: CallTurns, changed: readonly string[]): void;
  /** The call is over after `lengthMs`. */
  close(lengthMs: number): void;
};

export const NO_RECORDER: CallRecorder = { take: () => {}, close: () => {} };

export class CallWords {
  /** The calls going on, each with what stops it keeping words. */
  private readonly going = new Map<string, () => void>();

  constructor(
    private readonly db: AppDatabase,
    /** A call appeared, grew by a piece, ended or went. */
    private readonly changed: () => void,
  ) {}

  list(since: number): KeptCall[] {
    return keptCalls(this.db, since);
  }

  words(callId: string): KeptCallPiece[] {
    return keptCallPieces(this.db, callId);
  }

  /** A call deleted while it goes keeps no more of its words either. */
  delete(callId: string): void {
    this.going.get(callId)?.();
    removeCall(this.db, callId);
    emptyWriteAheadLog(this.db);
    this.changed();
  }

  purge(): void {
    for (const stop of this.going.values()) stop();
    removeEveryCall(this.db);
    emptyWriteAheadLog(this.db);
    this.changed();
  }

  record(callId: string, startedAt: number): CallRecorder {
    type Piece = Pick<CallWordRow, "atMs" | "seq" | "who" | "words" | "cut"> & {
      callTurn?: string;
      /** The row as last written, so only a change writes again. */
      written?: string;
    };
    const pieces = new Map<string, Piece>();
    let reply: string | undefined;
    // Providers send a cut each time the captain starts speaking, so one
    // after a reply played out cut nothing.
    const playedOut = new Set<string>();
    let seq = 0;
    let stopped = false;
    this.going.set(callId, () => {
      stopped = true;
      pieces.clear();
    });
    const piece = (id: string, who: Piece["who"], atMs: number): Piece => {
      let found = pieces.get(id);
      if (!found) {
        found = { atMs, seq: ++seq, who, words: "", cut: false };
        pieces.set(id, found);
      }
      return found;
    };
    const write = (id: string, one: Piece, lengthMs: number): void => {
      const { callTurn } = one;
      if (callTurn === undefined) return;
      const words = one.words.trim();
      const row = JSON.stringify([callTurn, words, one.cut]);
      if (row === one.written || (!words && one.written === undefined)) return;
      this.guarded(() => {
        const first = one.written === undefined;
        if (words) {
          keepCallWord(this.db, {
            callId,
            piece: id,
            startedAt,
            lengthMs,
            atMs: one.atMs,
            seq: one.seq,
            who: one.who,
            callTurn,
            words,
            cut: one.cut,
          });
          one.written = row;
        } else {
          removeCallWord(this.db, callId, id);
          delete one.written;
        }
        if (first || !words) this.changed();
      });
    };
    return {
      take: (event, turns, changed) => {
        if (stopped) return;
        const touched = new Set<string>();
        if (event.kind === "reply-start") {
          reply = event.reply;
          piece(reply, "voice", event.at);
        } else if (event.kind === "said" && reply) {
          piece(reply, "voice", event.at).words += event.text;
          touched.add(reply);
        } else if (event.kind === "reply-end") {
          playedOut.add(event.reply);
        } else if (event.kind === "reply-cut" && !playedOut.has(event.reply)) {
          const one = pieces.get(event.reply);
          if (one) one.cut = true;
          touched.add(event.reply);
        }
        for (const key of changed) {
          const turn = turns.keptTurn(key);
          if (!turn) continue;
          for (const word of turn.words) {
            const one = piece(word.id, "captain", event.at);
            one.callTurn = key;
            // Words still being written out may change: they wait to settle.
            if (word.settled) one.words = word.text;
            touched.add(word.id);
          }
          const standing = turn.reply ? pieces.get(turn.reply) : undefined;
          if (turn.reply && standing) {
            standing.callTurn = key;
            touched.add(turn.reply);
          }
        }
        for (const id of touched) {
          const one = pieces.get(id);
          if (one) write(id, one, event.at);
        }
      },
      close: (lengthMs) => {
        this.going.delete(callId);
        if (stopped) return;
        this.guarded(() => {
          keepCallLength(this.db, callId, lengthMs);
          this.changed();
        });
      },
    };
  }

  /** A write that fails never ends the call, and says only SQLite's code. */
  private guarded(write: () => void): void {
    try {
      write();
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      console.warn(`call words were not saved (${typeof code === "string" ? code : "unknown"})`);
    }
  }
}
