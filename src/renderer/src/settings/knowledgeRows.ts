import type {
  PanelKnowledgeCollection,
  PanelKnowledgeConceptRow,
  PanelKnowledgeDirectionRow,
  PanelKnowledgeFindingRow,
  PanelKnowledgeGraphConcept,
} from "@infinitary/contracts";
import { FACT_GAP } from "@shared/factGap";
import * as panel from "../../../panels/knowledge/messages.generated";
import { ruleLine } from "../../../panels/knowledge/ruleLine";
import {
  directionScopeName,
  directionTitle,
  EVERYWHERE,
  STANDING_WORDS,
  standingWarns,
} from "../../../panels/knowledge/words";
import type { ListEntry, ListGroup } from "./ListPage";

/**
 * Settings → Knowledge's rows (docs/knowledge.md, "Settings → Knowledge"):
 * every row has two lines, and a rule's second says who reads it and where
 * it was set from.
 */

export function ruleEntry(row: PanelKnowledgeDirectionRow): ListEntry {
  return {
    id: row.id,
    name: directionTitle(row),
    line: { wordings: [ruleLine(row), directionScopeName(row)] },
  };
}

/** The private scope every project shares, which only the first mate reads. */
const FIRST_MATE_ONLY = "captain";

/**
 * Rules by who reads them: Everywhere, then First mate only, then each
 * project in the order the collections are listed, then any other.
 */
export function ruleGroups(
  rows: readonly PanelKnowledgeDirectionRow[],
  collections: readonly PanelKnowledgeCollection[],
): ListGroup[] {
  const order = [
    EVERYWHERE,
    FIRST_MATE_ONLY,
    ...collections.map((one) => one.scope).filter((scope) => scope !== FIRST_MATE_ONLY),
  ];
  const rank = (scope: string) => {
    const at = order.indexOf(scope);
    return at < 0 ? order.length : at;
  };
  const groups = new Map<string, ListGroup>();
  for (const row of rows) {
    const group = groups.get(row.scope) ?? {
      id: row.scope,
      name: directionScopeName(row),
      entries: [],
    };
    group.entries.push(ruleEntry(row));
    groups.set(row.scope, group);
  }
  return [...groups.values()].sort((a, b) => rank(a.id) - rank(b.id));
}

export function findingEntry(row: PanelKnowledgeFindingRow): ListEntry {
  const sources = panel.knowledgePanelSourceCount({ count: row.sources });
  if (standingWarns(row.standing))
    return {
      id: row.id,
      name: row.statement,
      mark: "look",
      line: { wordings: [`${STANDING_WORDS[row.standing]}${FACT_GAP}${sources}`], look: true },
    };
  // The source count is last so a long condition drops whole, never shown cut.
  const about = row.conditions || row.about.map((concept) => concept.title).join(", ");
  return {
    id: row.id,
    name: row.statement,
    line: { wordings: about ? [`${about}${FACT_GAP}${sources}`, sources] : [sources] },
  };
}

export function conceptEntry(
  row: PanelKnowledgeConceptRow | PanelKnowledgeGraphConcept,
): ListEntry {
  return {
    id: row.id,
    name: row.title,
    line: { wordings: [panel.knowledgePanelFindingCount({ count: row.findings })] },
  };
}
