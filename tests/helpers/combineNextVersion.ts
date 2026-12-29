import type { BatchChange } from "@shared/batches";
import { expect, it } from "vitest";
import { combine } from "../../src/core/batches/combine";
import { AT, change, type Host, host, PARSER, run } from "./combineHost";

export function carriesBehindNextVersion(
  panelOn: (at: Host, from: string) => BatchChange,
  squashedThenChanged: (at: Host, parser: BatchChange) => string,
): void {
  // INF-1105's goal: a change built on another task's approved version merges "once that version
  // has merged, even while that task stays open after its merge", whatever that task brings next.
  it("carries only its own difference from the version that merged, behind the next version of the task that merge left open", async () => {
    const at = host();
    const parser = change(at, PARSER);
    const panel = panelOn(at, parser.head);
    const landed = squashedThenChanged(at, parser);
    const next = change(at, {
      ...PARSER,
      title: "fix(parser): read a date with no year",
      files: { "src/years.ts": "export const year = (text: string) => text.slice(0, 4);\n" },
      approvedAt: 2_500,
    });

    const result = await combine({
      repoDir: at.home,
      defaultBranch: "main",
      changes: [next, panel],
      at: AT,
      mergedBase: ({ taskId }) =>
        taskId === panel.taskId ? { head: parser.head, versions: [next.head], landed } : undefined,
    });

    expect(result.leftOut).toEqual([]);
    expect(result.members.map((member) => member.taskId)).toEqual([next.taskId, panel.taskId]);
    expect(run(at.home, "diff", "--name-only", `${result.head}~1`, result.head)).toBe(
      "src/panel.ts",
    );
    expect(run(at.home, "show", `${result.head}:src/parser.ts`)).toBe(
      "export const parse = (text: string) => zoned(text);",
    );
  });
}
