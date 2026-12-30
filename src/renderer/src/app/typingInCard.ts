import { TYPING_CONTROL_SELECTOR } from "@shared/keyboardOffer";

/** The frame that last said one of its text fields has the caret (`reportFrameTyping`). */
let typedFrame: HTMLIFrameElement | undefined;
const followers = new Set<() => void>();
const changed = () => {
  for (const follower of followers) follower();
};

/** A frame says whether one of its text fields has the caret; undefined once it no longer knows. */
export function noteFrameTyping(frame: HTMLIFrameElement, typing: boolean | undefined): void {
  if (typing) typedFrame = frame;
  else if (typedFrame === frame) typedFrame = undefined;
  changed();
}

/**
 * Whether a person is typing in the shown card (docs/card-authoring.md,
 * "Declared continuity"): focus rests in one of its text fields, or in its
 * frame, whose control the window cannot see, as `focusLanding.ts` counts it.
 * With `said`, a frame counts only once it said a text field of its own has
 * the caret, so a click on a card's words is reading, not typing.
 */
export function typingInShownCard(said = false): boolean {
  if (typeof document === "undefined") return false;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.closest('[data-window-region="card"]'))
    return false;
  return (
    (active instanceof HTMLIFrameElement && (!said || typedFrame === active)) ||
    active.isContentEditable ||
    active.matches(TYPING_CONTROL_SELECTOR)
  );
}

/** Calls `follower` whenever the answer above may have changed, once focus has settled. */
export function followTypingInCard(follower: () => void): () => void {
  const settled = () => window.setTimeout(follower, 0);
  followers.add(follower);
  // A move into or out of a frame reaches this window as its own blur or focus.
  window.addEventListener("focus", settled, true);
  window.addEventListener("blur", settled, true);
  return () => {
    followers.delete(follower);
    window.removeEventListener("focus", settled, true);
    window.removeEventListener("blur", settled, true);
  };
}
