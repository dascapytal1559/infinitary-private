import type { KnowledgeDirectionRow } from "@shared/knowledge";
import type { InboxStore } from "../storage/inboxStore";
import type { TypedWake } from "./wakes";

/** The inbox's name for the one ask, kept with no task (`ref` ""). */
export const DIRECTIONS_TO_REWRITE_ONCE = "directions-to-rewrite";

/**
 * The approved plan for readable rules: after it lands, the first mate
 * offers the rules already kept rewritten into a title, a body and the
 * captain's words, on one card, and rewrites none without the captain's
 * click (docs/knowledge.md, "A readable rule and its full record"). At the
 * first start that finds a current direction with no title, the first mate
 * is asked once, ever; a start that finds none records the ask as made.
 * Knowledge that cannot be read asks nothing and records nothing, so a
 * later start asks.
 */
export function askToRewriteDirections(deps: {
  knowledge: {
    directions: {
      untitled(): Pick<KnowledgeDirectionRow, "id">[] | { state: "unavailable"; reason: string };
    };
  };
  inbox: Pick<InboxStore, "woken" | "recordOnce">;
  notify: (wake: TypedWake) => void;
}): void {
  if (deps.inbox.woken("", DIRECTIONS_TO_REWRITE_ONCE)) return;
  const untitled = deps.knowledge.directions.untitled();
  if (!Array.isArray(untitled)) return;
  const directions = untitled.map((row) => `d:${row.id}`);
  if (directions.length === 0) {
    deps.inbox.recordOnce("", DIRECTIONS_TO_REWRITE_ONCE);
    return;
  }
  deps.notify({
    facts: { kind: "directions-to-rewrite", directions },
    once: DIRECTIONS_TO_REWRITE_ONCE,
  });
}
