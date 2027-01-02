import {
  type AdvocateGuessView,
  type AdvocateMark,
  advocateMarkFor,
  advocateMarkWords,
} from "@shared/advocateGuess";
import type { FrameAdvocate } from "@shared/plugins/bridge";
import { useCallback, useEffect, useState } from "react";
import { create } from "zustand";
import { type ReadRound, windowReads } from "../plugins/reads/oneTime";

/**
 * The Advocate's guess switch and its marks (docs/card-authoring.md, "The advocate's mark"), read
 * from the home when a window first needs them, again on each welcome, and kept current by
 * `inf:advocate-guess`. Null until read, and for good where the home is older than the switch, so
 * such a window draws no mark.
 */
const useStore = create<{ view: AdvocateGuessView | null }>(() => ({ view: null }));

let following = false;
/** Counts what the home last said: an answer asked for before a push never replaces it. */
let heard = 0;

function take(view: AdvocateGuessView): void {
  heard += 1;
  useStore.setState({ view });
}

function read(round?: ReadRound): Promise<void> {
  const asked = heard;
  const ask = () => window.infinitary.settings.advocateGuess();
  const answer = round ? round.ask("inf:settings:advocate-guess:get", [], ask) : ask();
  return answer.then(
    (view) => {
      if (asked === heard) take(view);
    },
    // A failed read keeps what the window had; the next welcome reads again.
    () => undefined,
  );
}

function follow(): void {
  if (following) return;
  try {
    window.infinitary.settings.onAdvocateGuess(take);
  } catch {
    // A window without the preload's settings API (a renderer test) draws no mark.
    return;
  }
  following = true;
  windowReads.follow((round) => read(round));
  void read();
}

export function useAdvocateGuess(): AdvocateGuessView | null {
  useEffect(follow, []);
  return useStore((s) => s.view);
}

/** Saves the switch; the answer stands at once, and a refusal rejects with the switch as it was. */
export async function setAdvocateGuess(on: boolean): Promise<void> {
  take(await window.infinitary.settings.setAdvocateGuess(on));
}

export type CardAdvocate = {
  /** What the card's body draws. */
  body: FrameAdvocate;
  mark?: AdvocateMark;
  /** Whether the guessed footer button carries the card's percent: it does when no mark in the body does. */
  counted: boolean;
  /** Takes the body's word on whether one of its marks carries the percent. */
  drawn: (percent: boolean) => void;
};

/** The advocate's mark for this exact version of a card, live or past. */
export function useCardAdvocate(cardId: string, offerId: string | undefined): CardAdvocate {
  const view = useAdvocateGuess();
  const mark = view ? advocateMarkFor(view, cardId, offerId) : undefined;
  const guessed = mark ? JSON.stringify(mark) : "";
  // The body's word stands for the mark it was handed; until it speaks of this one, a mark with
  // guessed options counts on them.
  const [heard, setHeard] = useState<{ guessed: string; percent: boolean }>();
  const drawn = useCallback((percent: boolean) => setHeard({ guessed, percent }), [guessed]);
  const inBody = heard?.guessed === guessed ? heard.percent : Boolean(mark?.fields.length);
  return {
    counted: !inBody,
    drawn,
    body: {
      on: view?.on ?? false,
      mark: mark?.fields.length
        ? {
            fields: mark.fields,
            percent: mark.percent,
            notSure: mark.notSure,
            say: advocateMarkWords(mark, true),
            sayAlone: advocateMarkWords(mark, false),
          }
        : null,
    },
    ...(mark ? { mark } : {}),
  };
}
