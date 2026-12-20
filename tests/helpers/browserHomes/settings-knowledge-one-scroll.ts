import { join } from "node:path";
import { KnowledgeStore } from "../../../src/core/storage/knowledgeStore";

/** Rules a person keeps for the first mate, one Directions page of them. */
const RULES: readonly [title: string, text: string][] = [
  ["Plain words", "Write every card in plain words."],
  ["Short replies", "Keep replies in a card's thread to three sentences."],
  ["Local time", "Write times in my own time zone, never UTC alone."],
  ["No exclamation points", "Leave exclamation points and emoji out of cards."],
  ["Ask before paying", "Ask me before anything that costs money."],
  ["Tests before merge", "Run the project's own checks before every merge card."],
  ["Name the pull request", "Link a pull request by its number on every card that names it."],
  ["One question per card", "Ask one question on a decision card, with its options in the open."],
  ["Pictures of changes", "Show a picture before and after for every change I can see."],
  ["Keep secrets out", "Keep keys and passwords off command lines and out of logs."],
  ["Morning summary", "Put what finished overnight on one note in the morning."],
  ["Small changes", "Prefer the smallest change that fixes the problem."],
  ["Say what broke", "When a check fails, say which one and show its output."],
  ["No force pushes", "Never force-push to the default branch."],
  ["Docs with code", "Update the docs a change makes stale in the same change."],
  ["Phone and desktop", "Change the phone apps together with the desktop when both show it."],
  ["Release notes", "Add a release note for every change a person can see."],
  ["Quiet evenings", "Send no notifications after nine in the evening."],
  ["Name the owner", "Name who owns each open item at the end of a report."],
  ["Keyboard first", "Make every new control work from the keyboard."],
];

/**
 * A home whose Directions list holds a whole page of rules heard from the
 * captain, saved through the knowledge store as the window's own change
 * saves one, so the list is long enough to scroll.
 */
export default function seed(userDataDir: string): void {
  const store = KnowledgeStore.open(join(userDataDir, "knowledge"));
  try {
    RULES.forEach(([title, text], index) => {
      const at = Date.UTC(2026, 11, 1 + index, 9, 0);
      store.saveDirection(
        {
          id: title.toLowerCase().replaceAll(" ", "-"),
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
    });
  } finally {
    store.close();
  }
}
