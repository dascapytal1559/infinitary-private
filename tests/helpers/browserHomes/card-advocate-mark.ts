import type { CardAction } from "@shared/cards";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "card-advocate-mark";

const PAST_ID = "card-advocate-mark-past";

type Input = { title: string; pastTitle: string; body: string; actions: CardAction[] };

/** Each card's thread, read when it shows, and the answered one whole. */
export const asked: HomeRead[] = [
  ["inf:cards:thread", [CARD_ID]],
  ["inf:cards:thread", [PAST_ID]],
  ["inf:cards:past", [PAST_ID]],
];

/**
 * The card-advocate-mark test's card and the same card once answered, with Settings' Advocate's
 * guess switch on and no guess yet.
 */
export default function seed(
  userDataDir: string,
  { title, pastTitle, body, actions }: Input,
): void {
  const db = openDatabase(userDataDir);
  try {
    new SettingsStore(db).setAdvocateGuess(true);
    const cards = new CardStore(db);
    for (const card of [
      { id: PAST_ID, title: pastTitle },
      { id: CARD_ID, title },
    ])
      cards.upsert({
        ...card,
        author: "firstmate",
        priority: 50,
        meta: "firstmate",
        body,
        status: "ready",
        createdAt: Date.now(),
        actions,
      });
    cards.resolve(PAST_ID, "later");
  } finally {
    db.close();
  }
}
