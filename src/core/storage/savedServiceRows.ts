/** The rows the Web search and Image generation lists keep in `settings` (`SettingsStore`). */

import type { SearchService } from "@shared/webSearch";
import { z } from "zod";

/**
 * The `web-search` row: the switches of the plan rows and Exa Free, the
 * value part 3 of the Web search list wrote. A build without added services
 * rewrites it whole, so the services live under a row of their own; a row's
 * switch a newer build adds stays as written.
 */
export const savedWebSearchSchema = z.looseObject({
  codex: z.boolean().optional(),
  claude: z.boolean().optional(),
  exa: z.boolean().optional(),
});
export type SavedWebSearch = z.infer<typeof savedWebSearchSchema>;

/** The `image-generation` row: each row's switch, kept loose so a newer build's rows stay. */
export const savedImageGenerationSchema = z.looseObject({
  codex: z.boolean().optional(),
  grok: z.boolean().optional(),
});

/**
 * An added search service as saved under `web-search-services`: its key's
 * Secrets reference (never the key), its switch when turned off and whether
 * the service last refused the key. `service` is read as any name, so a
 * service a newer build added keeps its place, switch and key here.
 */
const savedServiceSchema = z.looseObject({
  service: z.string().min(1),
  ref: z.string().min(1),
  allowed: z.literal(false).optional(),
  refused: z.literal(true).optional(),
});
export type SavedService = z.infer<typeof savedServiceSchema>;
/** Each entry is read on its own, so one a newer build writes in another shape hides no other. */
export const savedServicesSchema = z.looseObject({ services: z.array(z.unknown()) });
export const readService = (entry: unknown): SavedService | undefined => {
  const parsed = savedServiceSchema.safeParse(entry);
  return parsed.success ? parsed.data : undefined;
};
export type SavedSearchService = { service: SearchService; ref: string; refused?: true };
