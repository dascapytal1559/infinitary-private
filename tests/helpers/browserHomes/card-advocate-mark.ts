import type { CardAction } from "@shared/cards";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "card-advocate-mark";

/** The card-advocate-mark test's card, with Settings' Advocate's guess switch on and no guess yet. */
type Input = { title: string; body: string; actions: CardAction[] };

/** The card's thread, read when it shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

export default function seed(userDataDir: string, { title, body, actions }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    new SettingsStore(db).setAdvocateGuess(true);
    new CardStore(db).upsert({
      id: CARD_ID,
      title,
      author: "firstmate",
      priority: 50,
      meta: "firstmate",
      body,
      status: "ready",
      createdAt: Date.now(),
      actions,
    });
  } finally {
    db.close();
  }
}
