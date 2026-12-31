import { DIRECTION_ID_EXACT, KNOWLEDGE_ID_EXACT } from "@shared/knowledgeReadArgs";
import { z } from "zod";
import { type EntryFrom, shownEntry } from "../../app/stack";
import { useShellStore } from "../../app/store";
import type { SidePanelContribution } from "../contributions";
import { pluginHost, useContributions } from "../host";
import type { ContributionRegistry } from "../registry";
import { settingsPlaceState } from "./settingsPlace";

/**
 * Pointing at knowledge from the app's own surfaces (docs/knowledge.md,
 * "References in an answer" and "Knowledge used on a task"): a card body's
 * reference and a task record's Knowledge used row open Settings → Knowledge
 * with its one inspector on an entry - at an earlier revision too - the way
 * the Knowledge panel's own rows open it: Settings' `entry:<id>[@revision]`
 * item. Opening reads; it records no use, checks nothing and changes no task.
 *
 * These surfaces live only while the Knowledge panel does: it is registered
 * only in a build that keeps knowledge and has some to show (its gate,
 * `startGatedPanels`), so a stable build, a view of an older first mate and an
 * alpha with nothing recorded link nothing and list nothing.
 */

/** The Knowledge panel's id (src/panels/knowledge/manifest.json). */
export const KNOWLEDGE_PANEL = "knowledge";

/** Whether the window has Knowledge to open now. */
export function knowledgeHere(
  panels: Pick<ContributionRegistry<SidePanelContribution>, "get"> = pluginHost.sidePanels,
): boolean {
  return panels.get(KNOWLEDGE_PANEL) !== undefined;
}

export function useKnowledgeHere(): boolean {
  const panels = useContributions(pluginHost.sidePanels);
  return panels.some((panel) => panel.id === KNOWLEDGE_PANEL);
}

/** An entry to open: its id, its collection, and an earlier revision to read instead of the current one. */
export const knowledgeOpenSchema = z.strictObject({
  id: z.string().regex(KNOWLEDGE_ID_EXACT),
  scope: z.string().min(1).max(64),
  revision: z.number().int().positive().optional(),
});
export type KnowledgeOpen = z.infer<typeof knowledgeOpenSchema>;

/** The card, past card or task record a link was pressed in, which has the stage. */
function entryShown(): EntryFrom | undefined {
  const shown = shownEntry(useShellStore.getState());
  return shown && { cardId: shown.id };
}

/** The Settings item that opens the inspector on an entry, at a revision when one is named. */
export function knowledgeEntryItem(entry: Pick<KnowledgeOpen, "id" | "revision">): string {
  return `entry:${entry.id}${entry.revision === undefined ? "" : `@${entry.revision}`}`;
}

/**
 * Opens Settings → Knowledge with its inspector on `entry`. Leaving Settings
 * returns to the entry shown now. Answers whether Knowledge was there to open.
 */
export function openKnowledgeEntry(entry: KnowledgeOpen): boolean {
  const parsed = knowledgeOpenSchema.safeParse(entry);
  if (!parsed.success || !knowledgeHere()) return false;
  useShellStore.setState(
    settingsPlaceState(
      { section: "knowledge", item: knowledgeEntryItem(parsed.data) },
      entryShown(),
    ),
  );
  return true;
}

/**
 * Opens Settings → Knowledge on its Directions tab filtered to one project,
 * or Everywhere: Settings → Integrations' lines of directions that can let a
 * write go. Answers whether Knowledge was there to open.
 */
export function openKnowledgeDirections(scope: string): boolean {
  if (!knowledgeHere()) return false;
  useShellStore.setState(settingsPlaceState({ section: "knowledge", item: `directions:${scope}` }));
  return true;
}

/**
 * Opens Settings → Knowledge on one direction, by its whole id without the
 * `d:`: a card's link to a standing direction (docs/knowledge.md, "Directions
 * a card names"). Leaving Settings returns to the entry shown now. Answers whether
 * Knowledge was there to open.
 */
export function openKnowledgeDirection(id: string): boolean {
  if (!DIRECTION_ID_EXACT.test(`d:${id}`) || !knowledgeHere()) return false;
  useShellStore.setState(
    settingsPlaceState({ section: "knowledge", item: `d:${id}` }, entryShown()),
  );
  return true;
}
