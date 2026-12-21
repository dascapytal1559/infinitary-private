import type {
  PanelKnowledgeDirectionRead,
  PanelKnowledgeEntryRead,
  PanelReads,
  StoreValue,
} from "@infinitary/contracts";
import { type RefObject, useCallback, useEffect, useState } from "react";
import type { DirectionNote } from "../../../panels/knowledge/browserSlots";
import * as m from "../../../panels/knowledge/messages.generated";
import {
  entryIdOf,
  type Place,
  placeOf,
  type Selection,
  selectionItem,
  type Tab,
} from "../../../panels/knowledge/place";
import { directionTitle } from "../../../panels/knowledge/words";
import type { OpenItem } from "../app/onScreen";
import { useReportOpenItem } from "./reportOnScreen";

const TAB_WORDS: Record<Tab, () => string> = {
  directions: () => m.knowledgePanelTabDirections(),
  graph: () => m.knowledgePanelTabGraph(),
  concepts: () => m.knowledgePanelTabConcepts(),
  findings: () => m.knowledgePanelTabFindings(),
};

type Seen = Pick<Place, "tab" | "selection" | "detail" | "directionPage">;

/** What the inspector's selection is called, from the reads the inspector makes itself. */
function useTitle(reads: PanelReads, selection: Selection | null, page: number): string | null {
  const [held, setHeld] = useState<{ item: string; title: string } | null>(null);
  const item = selectionItem(selection);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a selection is its item
  useEffect(() => {
    if (!selection || item === null) return;
    const hold = (title: string | null) => setHeld(title === null ? null : { item, title });
    if (selection.kind === "direction")
      return reads.subscribe(
        "knowledge.direction",
        { id: selection.id, page },
        (read: PanelKnowledgeDirectionRead) =>
          hold(read.state === "ready" ? directionTitle(read.direction) : null),
      );
    const { revision } = selection;
    return reads.subscribe(
      "knowledge.entry",
      { id: entryIdOf(selection) ?? "", ...(revision ? { revision } : {}) },
      (read: PanelKnowledgeEntryRead) => hold(read.state === "ready" ? read.entry.title : null),
    );
  }, [reads, item, page]);
  return held && held.item === item ? held.title : null;
}

/**
 * What Settings → Knowledge has open, for the message box's label
 * (docs/composer.md, "What is on screen"): the rule, concept or finding its
 * inspector shows, else its tab. Answers the browser's `keep`, which hears
 * every place it moves to.
 */
export function useKnowledgeOnScreen({
  reads,
  page,
  born,
  editing,
}: {
  reads: PanelReads;
  /** The element the browser is drawn in. */
  page: RefObject<HTMLElement | null>;
  /** The place the browser starts at. */
  born: StoreValue;
  /** The rule being edited, "new" while one is written, or null. */
  editing: DirectionNote | "new" | null;
}): (place: StoreValue) => Promise<void> {
  const [seen, setSeen] = useState<Seen>(() => placeOf(born));
  const [narrow, setNarrow] = useState(false);
  const keep = useCallback(async (place: StoreValue) => {
    const { tab, selection, detail, directionPage } = placeOf(place);
    const next: Seen = { tab, selection, detail, directionPage };
    // The camera moves the place too, and changes nothing here.
    setSeen((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
  }, []);
  // A narrow browser draws its list or its inspector, never both, and says
  // which width it is only on its own element.
  useEffect(() => {
    const browser = page.current?.querySelector("[data-knowledge-browser]");
    if (!browser) return;
    const read = () => setNarrow(browser.hasAttribute("data-narrow"));
    const observer = new MutationObserver(read);
    observer.observe(browser, { attributeFilter: ["data-narrow"] });
    read();
    return () => observer.disconnect();
  }, [page]);

  const inspector = !narrow || seen.detail;
  const selection = inspector && !editing ? seen.selection : null;
  const item = selectionItem(selection);
  const title = useTitle(reads, selection, seen.directionPage);
  const open = (): OpenItem | null => {
    if (inspector && editing) {
      if (editing === "new") return null;
      return { id: `d:${editing.id}`, title: directionTitle(editing) };
    }
    if (item !== null) return title === null ? null : { id: item, title };
    return { id: `tab:${seen.tab}`, title: TAB_WORDS[seen.tab]() };
  };
  useReportOpenItem("knowledge", open());
  return keep;
}
