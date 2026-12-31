import { z } from "zod";

/**
 * What a press of "+N" in the fork's update graph asks for (FORK.md,
 * "Updating itself"; `build-changes-card.md`): the stretch pressed and the two
 * commits it runs between, as the graph named them, so the card always tells
 * the number that was pressed. `building` is the stretch a build under way
 * takes, `adds` what a new build would add to an older one kept.
 */
export const buildChangesAskSchema = z.strictObject({
  stretch: z.enum(["build", "building", "restart", "adds", "upstream"]),
  from: z.string().regex(/^[0-9a-f]{7,40}$/),
  to: z.string().regex(/^[0-9a-f]{7,40}$/),
});
export type BuildChangesAsk = z.infer<typeof buildChangesAskSchema>;
