import { z } from "zod";

/**
 * The reading the installed programs list prints (docs/programs-list.md,
 * "What the list must print"), in the list's own field names so that a field
 * here and in the list are found by one search. Its times are seconds since
 * 1970. Fields this app does not draw are dropped on the way in.
 */
const programSchema = z.object({
  id: z.string(),
  name: z.string(),
  purpose: z.string(),
  project: z.string(),
  /** The Kept running job this program is, by that job's id there. */
  kept_job: z.string().nullable(),
  computer: z.string().nullable(),
  command: z.string(),
  schedule: z.string(),
  last_run: z.number().nullable(),
  next_run: z.number().nullable(),
  result: z.string(),
  log: z.string().nullable(),
  stop: z.string(),
  /** Why it is one to look at; empty when nothing is wrong. */
  problems: z.array(z.string()),
  /** Whether it was running as the list asked; null where the list could not tell. An older home sends none. */
  running: z.boolean().nullable().optional(),
  /** What starts it: `scheduled`, `always` or `event`, or a later list's own word. An older home sends none. */
  kind: z.string().optional(),
  /** Set when its computer did not answer, so the rest is what it last said. */
  last_seen: z.number().nullable(),
  parts: z.array(z.object({ key: z.string(), computer: z.string(), result: z.string() })),
});

export const programsReadingSchema = z.object({
  schema: z.literal(1),
  read_at: z.number(),
  count: z.number().int(),
  to_look_at: z.number().int(),
  computers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      error: z.string().nullable(),
      /** What the list says it never covers there. */
      cannot_read: z.string().nullable(),
      last_read: z.number().nullable(),
    }),
  ),
  groups: z.array(z.object({ id: z.string(), name: z.string(), programs: z.array(z.string()) })),
  programs: z.array(programSchema),
});

export const programsViewSchema = z.object({
  /** Whether the first mate's computer has a programs list installed at all. */
  installed: z.boolean(),
  /** The last reading that came back whole, kept while later ones fail. */
  reading: programsReadingSchema.nullable(),
  /** When the newest read failed, in milliseconds; null once one succeeds. */
  failedAt: z.number().nullable(),
});

export type Program = z.infer<typeof programSchema>;
export type ProgramsReading = z.infer<typeof programsReadingSchema>;
export type ProgramsView = z.infer<typeof programsViewSchema>;
