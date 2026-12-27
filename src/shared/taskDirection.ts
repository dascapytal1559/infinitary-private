import { z } from "zod";

/** The note a task's record draws first on Info (docs/task-record.md, "A task's direction"). */
export const taskDirectionSchema = z.object({
  cardId: z.string(),
  title: z.string(),
  /** When the captain's Got it closed it (epoch ms). */
  at: z.number(),
});
export type TaskDirection = z.infer<typeof taskDirectionSchema>;

/**
 * The note id the newest progress event that said anything about direction
 * names, or null when it took it away or none ever did. A folded event carries
 * the newest of what it folded (`compactTimeline`).
 */
export function directionOf(
  timeline: readonly { kind: string; at: number; data?: Record<string, unknown> | null }[],
): string | null {
  let newest: { at: number; id: string | null } | undefined;
  for (const event of timeline) {
    if (event.kind !== "progress" && event.kind !== "compacted") continue;
    const id = event.data?.direction;
    if (typeof id !== "string" && id !== null) continue;
    const at = event.kind === "compacted" ? Number(event.data?.directionAt) : event.at;
    if (!newest || at >= newest.at) newest = { at, id };
  }
  return newest?.id ?? null;
}
