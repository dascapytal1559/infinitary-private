// The fork's additions to the panel contracts (FORK.md), in their own file so
// contracts.ts stays under the size check's warning line.
import type { PanelTaskRow } from "./contracts";

/** One open note: a card that asks nothing and has not been closed or put aside. */
export type PanelNoteRow = {
  cardId: string;
  title: string;
  /** Its task's key, project and tags; empty, and no tags, for a note about no task. */
  key: string;
  projectId: string;
  tags?: PanelTaskRow["tags"];
  createdAt: number;
  /** Not yet seen in this window. */
  unread?: true;
  /** It is the card on the stage now. */
  shown?: true;
  /** The note's own button, where it has one. */
  done?: { label: string; restWords: string };
};

/** What the fork adds to `PanelTaskBoard`. */
export type ForkPanelTaskBoard = {
  /**
   * The open notes the app's own Tasks panel lists under Notes, on a computer's window; absent with
   * none. They are not tasks and no count includes them.
   */
  notes?: PanelNoteRow[];
};

/** What the fork adds to `PanelPoint`. */
export type ForkPanelPoint = {
  /**
   * Brings back every card put aside, in every project whatever the window's
   * project focus, and opens the card list: what the Tasks panel's Show all
   * does. Once; putting cards aside works as before afterwards. Counts only
   * from their own click or key in this panel or card; answers false where
   * the host has no card list, as on a phone.
   */
  showAllCards: () => Promise<boolean>;
  /**
   * Closes a note from its Notes row, as the note's own button does. For the app's own Tasks panel:
   * it answers false in every other panel and on a phone. Counts only from their own click or key.
   */
  noteDone: (cardId: string) => Promise<boolean>;
};
