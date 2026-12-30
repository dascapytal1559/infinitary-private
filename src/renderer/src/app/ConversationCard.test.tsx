import type { ConversationRound } from "@shared/conversation";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { ConversationCard } from "./ConversationCard";
import { forgetConversationVisit, keepConversationVisit } from "./conversationVisit";

const answered = (
  id: string,
  title: string,
  presentation: "attention" | "decision",
): ConversationRound => ({
  id: `round-${id}`,
  at: Date.UTC(2026, 11, 23, 12, 0),
  kind: "choice",
  label: "Continue",
  card: { id, title, presentation },
});

afterEach(forgetConversationVisit);

// The captain's plan for one level on every card: a card with buttons reads
// Decision. A home on an older build still sends its saved rounds as Attention.
describe("a conversation tile's chip", () => {
  it("draws an older home's Attention as a decision, in the accent", () => {
    keepConversationVisit({
      loaded: {
        rounds: [
          answered("sign-in", "Your first mate needs you to sign in again", "attention"),
          answered("payments", "Which payment methods should the first release take?", "decision"),
        ],
        more: false,
        fallback: false,
        focus: null,
      },
      atFoot: true,
      heights: new Map(),
    });
    const html = renderToStaticMarkup(<ConversationCard entry={{ view: "cards" }} width={680} />);
    const chip = (id: string) => {
      const tile = html.split(`data-conversation-card="${id}"`)[1]?.split("</button>")[0] ?? "";
      const [, color] = tile.match(/[";]color:(var\(--[a-z-]+\))/) ?? [];
      return { color, words: tile.replace(/^[^>]*>/, "").replace(/<[^>]+>/g, "") };
    };
    expect(chip("sign-in")).toEqual({
      color: "var(--accent)",
      words: "DecisionYour first mate needs you to sign in again",
    });
    expect(chip("payments").color).toBe("var(--accent)");
  });
});
