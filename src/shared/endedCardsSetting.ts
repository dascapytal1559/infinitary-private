import { z } from "zod";

/**
 * Settings -> General's "Ended cards": `auto` takes every card its author
 * ends off the stack at once, `manual` keeps a card the person had seen,
 * marked ended, until they close it.
 */
export const endedCardsSchema = z.enum(["auto", "manual"]);
export type EndedCardsSetting = z.infer<typeof endedCardsSchema>;
