import type { KeptCall, KeptCallPiece } from "@shared/callWords";
import { formatNumber, formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { Button } from "../design/core/Button";
import { focusWithRing } from "../design/focus";
import { SpokenMark } from "../design/voice/CallControls";
import { CallSoundPlay } from "./conversationCallSound";

/**
 * Conversation's folded line for one call (docs/live-voice/kept-words.md):
 * opened, both sides' words in order with their times, Play where its sound
 * is kept (docs/live-voice/kept-sound.md), and Delete, which asks once.
 */

/** The lines the captain opened, kept while a card opened from the conversation stands in front. */
const useOpenCalls = create<{ open: ReadonlySet<string> }>(() => ({ open: new Set() }));

function setOpen(callId: string, open: boolean): void {
  useOpenCalls.setState((state) => {
    const next = new Set(state.open);
    if (open) next.add(callId);
    else next.delete(callId);
    return { open: next };
  });
}

/**
 * The calls that left words, read again whenever the home says they changed
 * and on each sign the conversation reads for. A home without the read, or a
 * read that fails, keeps what was last shown.
 */
export function useKeptCalls(since: number, signs: readonly unknown[]): readonly KeptCall[] {
  const [calls, setCalls] = useState<readonly KeptCall[]>(lastRead);
  const [pushes, setPushes] = useState(0);
  useEffect(
    () => window.infinitary.conversation.onCalls(() => setPushes((count) => count + 1)),
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: each is a sign of a new read
  useEffect(() => {
    let live = true;
    window.infinitary.conversation.calls(since).then(
      (read) => {
        if (!live) return;
        lastRead = read.calls;
        setCalls(read.calls);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [since, pushes, ...signs]);
  return calls;
}

/** The newest list read, so coming back to the conversation draws its lines at once. */
let lastRead: readonly KeptCall[] = [];

const clockWords = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${formatNumber(Math.floor(seconds / 60))}:${formatNumber(seconds % 60, { minimumIntegerDigits: 2 })}`;
};

const lengthWords = (ms: number) => {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds < 60
    ? formatNumber(seconds, { style: "unit", unit: "second", unitDisplay: "short" })
    : formatNumber(Math.round(seconds / 60), {
        style: "unit",
        unit: "minute",
        unitDisplay: "short",
      });
};

export function CallLine({ call }: { call: KeptCall }) {
  const open = useOpenCalls((state) => state.open.has(call.callId));
  const [pieces, setPieces] = useState<readonly KeptCallPiece[] | "unread" | null>(null);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const head = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const trash = useRef<HTMLButtonElement>(null);
  const play = useRef<HTMLButtonElement>(null);
  /** Where the keyboard goes once the row it asked from is drawn again. */
  const focusNext = useRef<"keep" | "delete" | null>(null);
  useLayoutEffect(() => {
    const to = focusNext.current === "keep" ? keep.current : trash.current;
    if (focusNext.current && to) {
      focusNext.current = null;
      focusWithRing(to);
    }
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: a grown or longer call is read again
  useEffect(() => {
    if (!open) return;
    let live = true;
    window.infinitary.conversation.callWords(call.callId).then(
      (read) => live && setPieces(read.pieces),
      () => live && setPieces("unread"),
    );
    return () => {
      live = false;
    };
  }, [open, call.callId, call.pieces, call.lengthMs]);

  const ask = (next: boolean) => {
    focusNext.current = next ? "keep" : "delete";
    setFailed(false);
    setAsking(next);
  };
  const remove = () => {
    setDeleting(true);
    // The line goes with the home's answer, so the keyboard moves off it first.
    const lines = [
      ...(head.current
        ?.closest("[data-conversation]")
        ?.querySelectorAll<HTMLElement>("[data-call-head]") ?? []),
    ];
    const at = head.current ? lines.indexOf(head.current) : -1;
    const beside = lines[at + 1] ?? lines[at - 1];
    window.infinitary.conversation.deleteCall(call.callId).then(
      () => {
        setOpen(call.callId, false);
        if (beside?.isConnected) focusWithRing(beside);
      },
      () => {
        setDeleting(false);
        setFailed(true);
      },
    );
  };
  // Escape answers the question with Keep, and leaves the conversation open.
  const keepOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    ask(false);
  };

  return (
    <div className="conversation-call" data-call={call.callId} data-open={open ? "" : undefined}>
      <button
        ref={head}
        type="button"
        className="conversation-call-head"
        data-call-head=""
        aria-expanded={open}
        onClick={() => {
          setAsking(false);
          setOpen(call.callId, !open);
        }}
      >
        <span className="conversation-call-chevron" aria-hidden="true">
          ›
        </span>
        {/* The line's own word names it; the mark stays on spoken messages alone. */}
        <span aria-hidden="true">
          <SpokenMark />
        </span>
        <span>{m.shellConversationCall()}</span>
        <span className="conversation-call-fact">
          {formatTime(call.startedAt, { hour: "numeric", minute: "2-digit" })} ·{" "}
          {lengthWords(call.lengthMs)}
        </span>
      </button>
      {open && pieces === "unread" && (
        <p className="conversation-notice">{m.shellConversationCallUnread()}</p>
      )}
      {open && Array.isArray(pieces) && (
        <ol className="conversation-call-words">
          {pieces.map((piece: KeptCallPiece, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a piece is only its place in the call
            <li key={index} data-who={piece.who}>
              <span className="conversation-call-at">{clockWords(piece.atMs)}</span>
              <span className="conversation-call-who">
                {piece.who === "captain"
                  ? m.shellConversationCallYou()
                  : m.shellConversationCallVoice()}
              </span>
              <span className="conversation-call-said">
                {piece.text}
                {piece.cut && (
                  <span className="conversation-call-cut">{m.shellConversationCallCutOff()}</span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape from either button answers Keep
        <div className="conversation-call-actions" onKeyDown={asking ? keepOnEscape : undefined}>
          {asking ? (
            <>
              <span>
                {call.sound?.plays
                  ? m.shellConversationCallDeleteAskSound()
                  : m.shellConversationCallDeleteAsk()}
              </span>
              <Button size="sm" variant="danger" disabled={deleting} onClick={remove}>
                {m.shellConversationCallDelete()}
              </Button>
              <Button ref={keep} size="sm" variant="secondary" onClick={() => ask(false)}>
                {m.shellConversationCallKeep()}
              </Button>
            </>
          ) : (
            <>
              {call.sound?.incomplete && (
                <span className="conversation-call-incomplete">
                  {m.shellConversationCallSoundIncomplete()}
                </span>
              )}
              {call.sound?.plays && <CallSoundPlay call={call} button={play} />}
              <Button ref={trash} size="sm" variant="ghost" onClick={() => ask(true)}>
                {m.shellConversationCallDelete()}
              </Button>
            </>
          )}
          {failed && <span role="alert">{m.shellConversationCallDeleteFailed()}</span>}
        </div>
      )}
    </div>
  );
}
