import { z } from "zod";

/**
 * Updates of the programs the crew runs on each computer (docs/devices.md,
 * "Updating the programs the crew runs"): Claude Code, Antigravity CLI and
 * Codex CLI, each the copy the person installed. Every computer reads which
 * copy it runs, that copy's version, the oldest one Infinitary drives and
 * the newest one released, and updates a copy only by running that copy's
 * own updater when asked.
 */

/** The programs, in the order every surface lists them. */
export const PROGRAM_IDS = ["claude-code", "antigravity-cli", "codex-cli"] as const;
export const programIdSchema = z.enum(PROGRAM_IDS);
export type ProgramId = z.infer<typeof programIdSchema>;

// i18n-exempt: product names, the same in every language
export const PROGRAM_NAMES: Record<ProgramId, string> = {
  "claude-code": "Claude Code",
  "antigravity-cli": "Antigravity CLI",
  "codex-cli": "Codex CLI",
};

/** Contract change name for the orders below (`program-updates.md`). */
export const PROGRAM_UPDATES_CHANGE = "program-updates";

/** How often a computer reads each program's newest release, at most. */
export const NEWEST_READ_MS = 4 * 60 * 60 * 1000;

const versionSchema = z.string().regex(/^\d{1,9}\.\d{1,9}\.\d{1,9}$/);

/** One installed program as the computer that runs it reads it. */
export const programFactSchema = z.strictObject({
  program: programIdSchema,
  /** The copy the crew runs there, and the one an update runs. */
  path: z.string().min(1).max(4096),
  version: versionSchema.optional(),
  /** The oldest version Infinitary there drives. */
  minimum: versionSchema.optional(),
  /** The newest release its source names, unread until the first read answers. */
  newest: versionSchema.optional(),
});
export type ProgramFact = z.infer<typeof programFactSchema>;

/**
 * Why an update did not run or did not finish:
 * - `moved`: the copy at that path is no longer the one the crew runs.
 * - `in-use`: Windows keeps a running program's file, so the update waits until its sessions end.
 * - `failed`: the updater ran and did not succeed; `output` holds the end of what it printed.
 * - `out-of-reach`: the computer could not be asked.
 * - `needs-infinitary`: the computer runs a version of Infinitary without these orders.
 */
export const programUpdateRefusalSchema = z.enum([
  "moved",
  "in-use",
  "failed",
  "out-of-reach",
  "needs-infinitary",
]);
export type ProgramUpdateRefusal = z.infer<typeof programUpdateRefusalSchema>;

/** The longest end of an updater's output kept with a failure. */
export const UPDATER_OUTPUT_CHARS = 2000;

const runAnswerSchema = z.union([
  z.strictObject({ ok: z.literal(true), version: versionSchema.optional() }),
  z.strictObject({
    ok: z.literal(false),
    refused: programUpdateRefusalSchema,
    output: z.string().max(UPDATER_OUTPUT_CHARS).optional(),
  }),
]);
export type ProgramRunAnswer = z.infer<typeof runAnswerSchema>;

/** The orders a home asks a computer that runs work, of one that lists `program-updates`. */
export const programUpdateOrders = {
  /** Each installed program there, its newest release read at most every `NEWEST_READ_MS`. */
  "inf:program-update:facts": {
    effect: "read",
    request: z.tuple([]),
    response: z.strictObject({ programs: z.array(programFactSchema).max(PROGRAM_IDS.length) }),
  },
  /**
   * Runs the copy's own updater (`<path> update`) when `path` is still the
   * copy the crew runs there, and answers the version it reads afterwards.
   */
  "inf:program-update:run": {
    effect: "change",
    request: z.tuple([
      z.strictObject({ program: programIdSchema, path: z.string().min(1).max(4096) }),
    ]),
    response: runAnswerSchema,
  },
} as const;

export type ProgramUpdateOrderChannel = keyof typeof programUpdateOrders;
export const PROGRAM_UPDATE_ORDER_CHANNELS = Object.keys(
  programUpdateOrders,
) as ProgramUpdateOrderChannel[];

export function isProgramUpdateOrderChannel(channel: string): channel is ProgramUpdateOrderChannel {
  return Object.hasOwn(programUpdateOrders, channel);
}

/**
 * Where one program's update stands: `waiting` for its sessions to end
 * (Windows), `updating`, `updated`, or `failed` with its refusal.
 */
export const programStepSchema = z.enum(["waiting", "updating", "updated", "failed"]);
export type ProgramStep = z.infer<typeof programStepSchema>;

/** One program on one computer, as every window and phone shows it. */
export const programRowSchema = z.strictObject({
  /** A program id; a view shows `name` for one it does not know. */
  program: z.string().min(1).max(64),
  name: z.string().min(1).max(64),
  version: versionSchema.optional(),
  newest: versionSchema.optional(),
  minimum: versionSchema.optional(),
  /** A newer release exists, or the installed one is older than `minimum`. */
  offered: z.boolean(),
  step: programStepSchema.optional(),
  refused: programUpdateRefusalSchema.optional(),
  output: z.string().max(UPDATER_OUTPUT_CHARS).optional(),
});
export type ProgramRow = z.infer<typeof programRowSchema>;

export const programComputerSchema = z.strictObject({
  /** Null for the first mate's own computer. */
  deviceId: z.string().min(1).max(64).nullable(),
  name: z.string().min(1).max(200),
  /** It runs a version of Infinitary that cannot read or update its programs. */
  needsInfinitary: z.literal(true).optional(),
  programs: z.array(programRowSchema).max(16),
});
export type ProgramComputer = z.infer<typeof programComputerSchema>;

export const programUpdatesViewSchema = z.strictObject({
  computers: z.array(programComputerSchema).max(256),
});
export type ProgramUpdatesView = z.infer<typeof programUpdatesViewSchema>;

/** Which computers, and optionally which programs there, an Update press updates. */
export const programUpdateRequestSchema = z.strictObject({
  computers: z
    .array(
      z.strictObject({
        deviceId: z.string().min(1).max(64).nullable(),
        programs: z.array(programIdSchema).max(PROGRAM_IDS.length).optional(),
      }),
    )
    .min(1)
    .max(256),
});
export type ProgramUpdateRequest = z.infer<typeof programUpdateRequestSchema>;

/** Numeric x.y.z order: whether `a` is older than `b`. */
export function olderThan(a: string, b: string): boolean {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff < 0;
  }
  return false;
}

/** Whether a row belongs in the update list: it has an update to offer, or one under way or just done. */
export function listsRow(row: ProgramRow): boolean {
  return row.offered || row.step !== undefined;
}

/**
 * The update list: each computer with a program to list, showing only
 * those, then each computer too old to say which it runs.
 */
export function updateList(view: ProgramUpdatesView): ProgramComputer[] {
  const listed = view.computers
    .map((computer) => ({ ...computer, programs: computer.programs.filter(listsRow) }))
    .filter((computer) => computer.programs.length > 0);
  return [...listed, ...view.computers.filter((computer) => computer.needsInfinitary)];
}

/** How many programs have an update to offer, on how many computers. */
export function offeredCount(view: ProgramUpdatesView): { programs: number; computers: number } {
  let programs = 0;
  let computers = 0;
  for (const computer of view.computers) {
    const offered = computer.programs.filter((row) => row.offered).length;
    programs += offered;
    if (offered > 0) computers += 1;
  }
  return { programs, computers };
}

/** Whether any program anywhere is waiting for or running its update. */
export function programUpdatesRunning(view: ProgramUpdatesView): boolean {
  return view.computers.some((computer) =>
    computer.programs.some((row) => row.step === "waiting" || row.step === "updating"),
  );
}
