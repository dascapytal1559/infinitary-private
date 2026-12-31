import type { PanelKnowledgeDirectionRow } from "@infinitary/contracts";
import { FACT_GAP } from "@infinitary/ui";
import * as m from "./messages.generated";
import { directionOrigin, directionScopeName } from "./words";

/**
 * A rule's second line in a list, who reads it and where it was set from, the same on the desktop's
 * Settings → Knowledge and the phone's Knowledge page (docs/knowledge.md, "Settings → Knowledge").
 * It lives in the panel's folder because the phone's page is the panel's browser card, which may
 * import only files here.
 */

/** Where a rule's current revision was set from, in a word or two. */
export function setFrom(row: Pick<PanelKnowledgeDirectionRow, "heard" | "origin">): string {
  switch (row.heard?.from) {
    case "card":
      return m.knowledgePanelFromCard();
    case "turn":
      return m.knowledgePanelFromMessage();
    case "crewmate-tab":
      return m.knowledgePanelFromCrewmateTab();
    case "standing":
      return m.knowledgePanelFromStanding();
    case "window":
      return m.knowledgePanelFromSettings();
    default:
      // The captain's words from before the app kept where it heard them.
      return row.origin === "captain-turn"
        ? m.knowledgePanelFromEarlier()
        : directionOrigin(row.origin);
  }
}

export function ruleLine(
  row: Pick<PanelKnowledgeDirectionRow, "heard" | "origin" | "scope" | "scopeName" | "model">,
): string {
  // The model's own id, without its provider: a custom connection's id may itself hold a slash.
  const model = row.model?.slice(row.model.indexOf("/") + 1);
  return [directionScopeName(row), setFrom(row), model].filter(Boolean).join(FACT_GAP);
}
