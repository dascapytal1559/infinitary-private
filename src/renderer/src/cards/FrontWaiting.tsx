import * as m from "@shared/i18n/messages.generated";
import { readCardsAgain } from "../app/cardsReadAgain";
import { useShellStore } from "../app/store";
import { Button } from "../design";

/** Brings an open card back if it was put away, then shows it. */
export async function bringForward(cardId: string): Promise<void> {
  if (useShellStore.getState().cards.find((card) => card.id === cardId)?.minimized) {
    await window.infinitary.cards.minimize(cardId, false);
    await readCardsAgain(useShellStore.getState);
  }
  useShellStore.getState().focusCard(cardId);
}

/**
 * The line a task's front card draws for the decision of the same task
 * waiting on the captain (FORK.md, "A task's front card"): its title and
 * Open, which brings that card back if it was put away and shows it.
 */
export function FrontWaiting({ waiting }: { waiting: { id: string; title: string } }) {
  return (
    <div
      data-front-waiting={waiting.id}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--space-3)",
        minWidth: 0,
        fontSize: "var(--text-xs)",
      }}
    >
      <span
        style={{
          flex: 1,
          minWidth: 0,
          color: "var(--fg-2)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
        title={waiting.title}
      >
        {m.cardFrontWaiting({ title: waiting.title })}
      </span>
      <Button
        variant="secondary"
        size="sm"
        data-front-waiting-open=""
        onClick={() => void bringForward(waiting.id)}
        style={{ flex: "none" }}
      >
        {m.cardFrontWaitingOpen()}
      </Button>
    </div>
  );
}
