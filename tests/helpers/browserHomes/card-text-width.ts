import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { TaskService } from "../../../src/core/tasks/taskService";
import { RISK_DIMENSIONS, type RiskAssessment } from "../../../src/shared/cards";
import type { HomeRead } from "../browserFreshHome";

/** A note answering one of the captain's messages: what they asked and what it says. */
type Note = { ask: string; title: string; body: string; risk?: boolean };
type Input = { notes: Note[] };

const MOST = 3;

/** Each note's thread, read when it shows or is prepared. */
export const asked: HomeRead[] = Array.from({ length: MOST }, (_, i) => [
  "inf:cards:thread",
  [`text-width-${i + 1}`],
]);

const RISK: RiskAssessment = {
  declared: Object.fromEntries(
    RISK_DIMENSIONS.map((name) => [name, { level: "low", why: "Only the drawing changes." }]),
  ) as RiskAssessment["declared"],
};

/**
 * The first mate's notes, the first on top, each with no stored width, as the
 * host leaves a long note (`decidedCardWidth`), and its You asked line.
 */
export default function seed(userDataDir: string, { notes }: Input): void {
  if (notes.length > MOST) throw new Error(`The seed shows at most ${MOST} notes`);
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    const cards = new CardStore(db);
    for (const [i, note] of notes.entries()) {
      const id = `text-width-${i + 1}`;
      const task = tasks.capture.fileQuestion({
        id: `${id}-task`,
        title: note.title,
        outcome: null,
        cardId: id,
      });
      tasks.capture.openAsk({ id: `ask-${id}`, text: note.ask });
      tasks.capture.attachAsk(`ask-${id}`, task.id, "tool:emit_card", true);
      tasks.capture.closeAsk(`ask-${id}`, "closed");
      cards.upsert({
        id,
        author: "firstmate",
        meta: "firstmate",
        priority: 60 - i,
        title: note.title,
        body: note.body,
        status: "ready",
        createdAt: i + 1,
        actions: [],
        ...(note.risk ? { risk: RISK } : {}),
      });
    }
  } finally {
    db.close();
  }
}
