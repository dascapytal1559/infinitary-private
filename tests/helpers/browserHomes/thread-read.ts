import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

type Input = { cardId: string; title: string; body?: string };

export const asked: HomeRead[] = [["inf:cards:thread", ["fm-thread-read"]]];

/** The first mate's own decision with a question under it and its answer, which no device has shown yet. */
export default function seed(userDataDir: string, { cardId, title, body }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    cards.upsert({
      id: cardId,
      title,
      body: body ?? "<p>The release window moves to Thursday, after the long check finishes.</p>",
      author: "firstmate",
      meta: "firstmate",
      priority: 50,
      createdAt: Date.now(),
      status: "ready",
      actions: [
        { id: "wait", label: "Wait for Thursday", default: true },
        { id: "now", label: "Release today" },
      ],
    });
    cards.appendMessage({ cardId, who: "captain", text: "How long does the check take?" });
    cards.appendMessage({ cardId, who: "firstmate", text: "Four hours." });
  } finally {
    db.close();
  }
}
