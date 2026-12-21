import type { PanelKnowledgeDirectionRead, PanelProps } from "@infinitary/contracts";
import type { ComponentProps, ReactNode } from "react";

/**
 * The knowledge browser's two slots, which Settings → Knowledge fills (docs/knowledge.md, "Settings → Knowledge").
 * What Settings adds goes through them, so ./cards/browser.tsx stays as near upstream's file as it can and a sync
 * merges upstream's edits to it.
 */

export type DirectionNote = Extract<PanelKnowledgeDirectionRead, { state: "ready" }>["direction"];

/** A list and inspector split the reader can move. */
export type BrowserSplit = {
  /** What the split puts on the element that holds the list and the inspector. */
  body: ComponentProps<"div"> & { [name: `data-${string}`]: string | undefined };
  /** Drawn between the list and the inspector while both show. */
  divider: ReactNode;
};

/** The controls that edit Directions. */
export type BrowserEditor = {
  /** Beside the Project filter: New rule. */
  newRule: ReactNode;
  /** In a direction's inspector, under its chips: Edit and Retire. */
  actions: (note: DirectionNote) => ReactNode;
  /** The open form, in the inspector's place, or null while no rule is written. */
  form: ReactNode;
};

/** Settings has no `rail`, `asks` or `cards` to give, so the browser asks only for what it reads. */
export type BrowserProps = Pick<PanelProps, "card" | "reads" | "point" | "view"> & {
  split?: BrowserSplit;
  editor?: BrowserEditor;
};
