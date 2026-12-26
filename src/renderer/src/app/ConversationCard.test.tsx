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

// The captain's ask that Attention and the first mate's urgent card stop
// looking alike (INF-962's approved plan): Attention is amber on a
// conversation tile too, as it is on the card itself.
describe("a conversation tile's chip", () => {
  it("draws Attention in the warning color and a decision in the accent", () => {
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
      color: "var(--warn)",
      words: "AttentionYour first mate needs you to sign in again",
    });
    expect(chip("payments").color).toBe("var(--accent)");
  });
});
