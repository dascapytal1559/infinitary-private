import { addColumn } from "./addColumn";
import type { AppDatabase } from "./db";

/**
 * This fork's `cards.model_id` (FORK.md, "A card head names the task's current
 * model"): the model (`provider/id`) that wrote a crewmate card's version, so a
 * later switch is told by id rather than by a label that Settings can rename.
 * It is added outside `MIGRATIONS`, as `priority_card` is, so upstream's next
 * migration number stays upstream's.
 */
export function addCardModelIdColumn(db: AppDatabase): void {
  addColumn(db, "cards", "model_id", "TEXT");
}
