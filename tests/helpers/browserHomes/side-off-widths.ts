import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { CardWidth } from "../../../src/shared/cards";
import type { HomeRead } from "../browserFreshHome";

type Note = { title: string; body: string; width: CardWidth };
type Input = { notes: Note[] };

const MOST = 3;

/** Each note's thread, read when it shows or is prepared. */
export const asked: HomeRead[] = Array.from({ length: MOST }, (_, i) => [
  "inf:cards:thread",
  [`side-off-${i + 1}`],
]);

/** The first mate's notes, the first on top, each at the width its author chose. */
export default function seed(userDataDir: string, { notes }: Input): void {
  if (notes.length > MOST) throw new Error(`The seed shows at most ${MOST} notes`);
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    for (const [i, note] of notes.entries()) {
      cards.upsert({
        id: `side-off-${i + 1}`,
        author: "firstmate",
        meta: "firstmate",
        priority: 50 - i,
        title: note.title,
        body: note.body,
        status: "ready",
        createdAt: i + 1,
        actions: [],
        width: note.width,
      });
    }
  } finally {
    db.close();
  }
}
