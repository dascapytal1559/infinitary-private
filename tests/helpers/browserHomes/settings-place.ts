import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "settings-place-plan";

type Input = { titles: [string] };

/** The card's thread, read when it shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

/** One of the first mate's decisions, up when the window opens, for Settings to open over or beside. */
export default function seed(userDataDir: string, { titles }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: CARD_ID,
      author: "firstmate",
      meta: "firstmate",
      priority: 30,
      title: titles[0],
      body: "<p>I recommend the second plan: it keeps billing and login in one release.</p>",
      status: "ready",
      createdAt: Date.now(),
      actions: [
        { id: "later", label: "Save for later", variant: "secondary" },
        { id: "go", label: "Approve", variant: "primary", default: true },
      ],
    });
  } finally {
    db.close();
  }
}
