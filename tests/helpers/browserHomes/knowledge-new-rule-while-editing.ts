import { join } from "node:path";
import { KnowledgeStore } from "../../../src/core/storage/knowledgeStore";
import type { HomeRead } from "../browserFreshHome";

/** The one rule the story edits, as the captain kept it. */
type Input = { id: string; title: string; text: string };

/** The rule's own read, which its inspector and its Edit read from. */
export const asked: HomeRead[] = [["inf:knowledge:direction", [{ id: "plain-words", page: 0 }]]];

/**
 * One First mate only rule heard from the captain, saved through the
 * knowledge store as the window's own change saves one.
 */
export default function seed(userDataDir: string, { id, title, text }: Input): void {
  const store = KnowledgeStore.open(join(userDataDir, "knowledge"));
  try {
    const at = Date.UTC(2026, 11, 15, 9, 0);
    store.saveDirection(
      {
        id,
        scope: "captain",
        title,
        text,
        origin: "captain-turn",
        revision: 1,
        retired: false,
        createdAt: at,
        updatedAt: at,
      },
      "publish",
      "Written in Settings",
      { from: "window" },
    );
  } finally {
    store.close();
  }
}
