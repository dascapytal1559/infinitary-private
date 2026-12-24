import { composeTurnText } from "@shared/composer";
import { useSyncExternalStore } from "react";
import { useShellStore } from "../app/store";
import type { CollectAnswers } from "./PrototypeBody";

/**
 * The send key from a card's question (docs/keyboard.md, "Moving between a
 * card's questions"): ⌘Enter, or Ctrl+Enter, on a named question of the
 * shown card's body sends what the field's Send arrow sends, as a reply that
 * never closes the card. With nothing to send but the person's own picks (a
 * Recommended option picked included) it sends the answers alone, and with
 * nothing picked either the caret goes to the card's field, or Chat opens
 * the thread on a card with no field of its own.
 *
 * The body's bridge offers the key, and the main process has already said it
 * was the person's own press in that frame (`sendQuestionKey`), so this
 * only decides what the press sends.
 */
export function sendFromQuestion(
  cardId: string,
  collect: CollectAnswers,
  from: Element | null,
): void {
  // Only the shown card's body, and only a card whose Send or Chat is drawn:
  // one with neither takes no reply from its body.
  const shown = from?.closest('[data-card-layer] [data-stage-entry="shown"]');
  const chat = shown?.querySelector<HTMLButtonElement>(`[data-card-chat="${CSS.escape(cardId)}"]`);
  if (!shown || !chat) return;
  if (chat.hasAttribute("data-card-chat-opens")) {
    chat.click();
    return;
  }
  const field = shown.querySelector<HTMLTextAreaElement>(
    `[data-card-reply="${CSS.escape(cardId)}"] textarea`,
  );
  const s = useShellStore.getState();
  const something =
    composeTurnText(s.replyDrafts[cardId] ?? "", []).length > 0 ||
    (s.replyImages[cardId]?.length ?? 0) > 0 ||
    (s.replyPastes[cardId]?.length ?? 0) > 0 ||
    (s.replyFiles[cardId]?.length ?? 0) > 0 ||
    (s.replyNotes[cardId]?.length ?? 0) > 0;
  // Send's own press: the caret goes to the field, and what is there goes.
  if (something) {
    chat.click();
    return;
  }
  // As a send leaves it: the caret in the field.
  field?.focus();
  if ((s.cardAnswers[cardId]?.picked ?? 0) > 0) void s.sendReply(cardId, collect, true);
}

/** The cards whose body has focus on a question now, for Send's key hint. */
const asking = new Set<string>();
const listeners = new Set<() => void>();

export function noteAsking(cardId: string, on: boolean): void {
  if (asking.has(cardId) === on) return;
  if (on) asking.add(cardId);
  else asking.delete(cardId);
  for (const listener of listeners) listener();
}

/** Whether focus rests on one of the card's questions: Send then names the send key. */
export function useAsking(cardId: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => asking.has(cardId),
  );
}
