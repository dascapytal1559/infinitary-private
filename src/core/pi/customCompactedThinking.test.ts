import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { withoutCompactedThinking } from "./customCompactedThinking";

/**
 * Thinking produced after a compaction summary is sent back as usual
 * (docs/custom-api.md), even when the turn's request started in the
 * millisecond Pi stamped the summary. The stamps are one recorded run of
 * customApiCompactedThinking.test.ts where it did: the kept turn started 9 ms
 * before the summary and the turn after it 0 ms after, and that run sent the
 * new turn's thinking nowhere.
 */

// A Messages connection's model as its check states it (`statedWay`).
const model = {
  id: "claude-opus-5-5",
  api: "anthropic-messages",
  provider: "firstmate-custom-synthetic",
  reasoning: true,
  compat: { forceAdaptiveThinking: true },
} as Model<Api>;

const SUMMARY_STAMP = 1_797_349_992_660;

function readTurn(n: number, part: number, timestamp: number): AssistantMessage {
  return {
    role: "assistant",
    content: [
      {
        type: "thinking",
        thinking: `Thought ${n}: read the next part.`,
        thinkingSignature: `sig-${n}`,
      },
      { type: "toolCall", id: `toolu_${n}`, name: "session_read", arguments: { part } },
    ],
    api: "anthropic-messages",
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 30,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 30,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "toolUse",
    timestamp,
  };
}

describe("a custom Messages connection's context after compaction", () => {
  it("keeps the thinking of a turn that started in the summary's millisecond", () => {
    const messages: AgentSession["messages"] = [
      {
        role: "compactionSummary",
        summary: "## Goal\nRead every part.\n\n## Progress\nSome parts read.",
        tokensBefore: 48_000,
        timestamp: SUMMARY_STAMP,
      },
      readTurn(23, 10, SUMMARY_STAMP - 9),
      {
        role: "toolResult",
        toolCallId: "toolu_23",
        toolName: "session_read",
        content: [{ type: "text", text: "Part 10:" }],
        isError: false,
        timestamp: SUMMARY_STAMP - 8,
      },
      readTurn(25, 11, SUMMARY_STAMP),
      {
        role: "toolResult",
        toolCallId: "toolu_25",
        toolName: "session_read",
        content: [{ type: "text", text: "Part 11:" }],
        isError: false,
        timestamp: SUMMARY_STAMP + 1,
      },
    ];
    const sent = withoutCompactedThinking(messages, model, "medium");
    const thinking = sent.flatMap((message) =>
      message.role === "assistant"
        ? [message.content.flatMap((block) => (block.type === "thinking" ? [block.thinking] : []))]
        : [],
    );
    expect(thinking).toEqual([[], ["Thought 25: read the next part."]]);
  });
});
