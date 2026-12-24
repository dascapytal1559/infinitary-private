import { z } from "zod";
import type { DeviceSystem } from "./devices.ts";
import { commitSchema } from "./workIdentity.ts";

/**
 * A step only the captain can do that runs a command (docs/required-actions.md,
 * "A step that runs in your terminal"): the exact command, the computers where
 * it may run, and the folder and version it must run in. Nothing runs on the
 * host's own say, and the crew cannot start it: the person presses Return in
 * their terminal or confirms in the paired window's SSH review, or, for an
 * administrator command a window offers it for, types their password on the card.
 */
/** The id of the first mate's own computer, as `computer_versions` and `move_task` name it. */
export const TERMINAL_HOME_ID = "this-mac";
/** Lines of the run's output the step's thread keeps. */
export const TERMINAL_OUTPUT_LINES = 200;
/** Characters of the run's output the step's thread keeps, from its end. */
export const TERMINAL_OUTPUT_CHARS = 16_000;

/** Unicode's default-ignorable characters, which a terminal or a card draws as nothing or not at all. */
const INVISIBLE = /^\p{Default_Ignorable_Code_Point}$/u;

/**
 * Why a character may not stand in a command, folder or title a terminal
 * prints, or undefined when it may: one that moves the cursor, hides text
 * or reorders it would let the terminal show something other than what runs.
 * Newline and tab stay in a command; nothing else below space, DEL, the C1
 * controls, the direction marks, every default-ignorable character (zero-width
 * marks, the byte-order mark, the soft hyphen, fillers, variation selectors
 * and tag characters among them) and a lone surrogate.
 */
export function refusedCharacter(code: number, allowLines: boolean): string | undefined {
  if ((code === 0x0a || code === 0x09) && allowLines) return undefined;
  if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) return "a control character"; // i18n-exempt: a refusal served to the model stays English
  // The direction marks are default-ignorable too; they are named for what they do.
  if (
    code === 0x200e ||
    code === 0x200f ||
    code === 0x061c ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  )
    return "a direction-changing character";
  if (code >= 0xd800 && code <= 0xdfff) return "a lone surrogate"; // i18n-exempt: a refusal served to the model stays English
  if (INVISIBLE.test(String.fromCodePoint(code))) return "an invisible character"; // i18n-exempt: a refusal served to the model stays English
  return undefined;
}

/** The first refused character of `text`, by its 1-based position in characters. */
export function firstRefusedCharacter(
  text: string,
  allowLines: boolean,
): { position: number; code: number; why: string } | undefined {
  let position = 0;
  for (let index = 0; index < text.length; ) {
    const code = text.codePointAt(index) as number;
    position += 1;
    // A lone surrogate reads as itself; a pair as one character.
    const paired = code > 0xffff;
    const why = refusedCharacter(code, allowLines);
    if (why) return { position, code, why };
    index += paired ? 2 : 1;
  }
  return undefined;
}

function hex(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

function refuseCharacters(
  text: string,
  allowLines: boolean,
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  const found = firstRefusedCharacter(text, allowLines);
  if (!found) return;
  // i18n-exempt: a refusal served to the model, which stays English (docs/i18n.md)
  ctx.addIssue({
    code: "custom",
    path,
    message: `character ${found.position} (${hex(found.code)}) is ${found.why}; ${allowLines ? "a command may hold newlines and tabs, but no other control, invisible or direction-changing character" : "it may hold no control, invisible or direction-changing character"}, so the terminal shows exactly what runs`,
  });
}

const computerId = z.string().min(1).max(128);

export type RequiredActionTerminal = {
  command: string;
  on: string[];
  folder?: string;
  version?: string;
  /**
   * The whole command runs as root, and is written without `sudo`. For a Mac
   * or Linux computer that supports it, a Mac window or a phone (a paired view included)
   * draws a password field on the step's card and sends the password by its own
   * request. Run in Terminal on a Mac or Linux computer runs it with sudo in
   * front, and a window from before this fact reads it that way
   * (`administratorCommand`).
   */
  administrator?: true;
};

/**
 * The longest administrator command a step declares. Whether it also fits the
 * password's order to another computer is measured in bytes at the press.
 */
export const ADMINISTRATOR_COMMAND_MAX = 8_000;

export const requiredActionTerminalSchema: z.ZodType<RequiredActionTerminal> = z
  .object({
    command: z.string().min(1),
    on: z.array(computerId).min(1),
    folder: z.string().min(1).max(1024).optional(),
    version: z.string().optional(),
    administrator: z.literal(true).optional(),
  })
  .strict()
  .superRefine((terminal, ctx) => {
    refuseCharacters(terminal.command, true, ["command"], ctx);
    if (terminal.command.trim() === "")
      ctx.addIssue({ code: "custom", path: ["command"], message: "the command is blank" }); // i18n-exempt: a refusal served to the model stays English
    if (terminal.folder !== undefined) {
      refuseCharacters(terminal.folder, false, ["folder"], ctx);
      if (!isAbsoluteFolder(terminal.folder))
        ctx.addIssue({
          code: "custom",
          path: ["folder"],
          message:
            "the folder must be absolute, such as /Users/sam/project or C:\\Users\\sam\\project, never relative", // i18n-exempt: a refusal served to the model stays English
        });
    }
    if (terminal.version !== undefined) {
      if (terminal.folder === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["version"],
          message: "a version pins a folder: name the folder it must be at, or leave version out", // i18n-exempt: a refusal served to the model stays English
        });
      if (!commitSchema.safeParse(terminal.version).success)
        ctx.addIssue({
          code: "custom",
          path: ["version"],
          message:
            "the version is a full commit id from git rev-parse: 40 hex characters, or 64 in a SHA-256 repository", // i18n-exempt: a refusal served to the model stays English
        });
    }
    if (terminal.administrator && terminal.command.length > ADMINISTRATOR_COMMAND_MAX)
      ctx.addIssue({
        code: "custom",
        path: ["command"],
        message: `an administrator command is at most ${ADMINISTRATOR_COMMAND_MAX} characters; put longer work in a script the folder's version pins`, // i18n-exempt: a refusal served to the model stays English
      });
    if (new Set(terminal.on).size !== terminal.on.length)
      ctx.addIssue({ code: "custom", path: ["on"], message: "a computer is named twice" }); // i18n-exempt: a refusal served to the model stays English
  });

/** Absolute on a Mac or Linux computer (/...), or on a Windows PC (C:\... or \\server\...). */
export function isAbsoluteFolder(folder: string): boolean {
  return /^\//.test(folder) || /^[A-Za-z]:[\\/]/.test(folder) || /^\\\\[^\\]/.test(folder);
}

/** A POSIX shell word holding exactly `text`. */
export function shellQuote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/**
 * An administrator command as a terminal, an older window and an older
 * computer read it: sudo in front of the whole of it, so no `&&` or pipe
 * leaves part of it outside root.
 */
export function administratorCommand(command: string): string {
  return `sudo /bin/sh -c ${shellQuote(command)}`; // i18n-exempt: shell code
}

/** A computer a step may name, as the home knows it now. */
export type TerminalComputer = { id: string; name: string; system?: DeviceSystem };

/**
 * The refusal for a step's computers the home does not know, naming every
 * one it does, or undefined when each is known (docs/required-actions.md).
 */
export function unknownComputersRefusal(
  actionId: string,
  on: readonly string[],
  known: readonly TerminalComputer[],
): string | undefined {
  const ids = new Set(known.map((computer) => computer.id));
  const unknown = on.filter((id) => !ids.has(id));
  if (unknown.length === 0) return undefined;
  return `Required action ${actionId}: terminal.on names ${unknown.map((id) => `"${id}"`).join(", ")}, which is no computer of this first mate's. Name one or more of: ${known.map((computer) => `${computer.id} (${computer.name})`).join(", ")}.`; // i18n-exempt: a refusal served to the model stays English
}

/** The host op the step's Run in Terminal button carries (`TerminalStepPress` as JSON). */
export const TERMINAL_STEP_OP = "run-terminal-step" as const;
export const terminalStepPressSchema = z.object({
  task: z.string().min(1),
  generation: z.number().int().positive(),
  /** The computers the button may show on, so each window can drop it elsewhere. */
  on: z.array(computerId).min(1),
});
export type TerminalStepPress = z.infer<typeof terminalStepPressSchema>;

/** The order the home sends a computer that runs work to open a step there. */
export const TERMINAL_STEP_ORDER = "inf:computer:terminal-step";
export const terminalStepRunSchema = z.object({
  runId: z.string().min(1).max(64),
  task: z.string().min(1).max(128),
  generation: z.number().int().positive(),
  title: z.string().min(1).max(200),
  command: z.string().min(1),
  folder: z.string().min(1).max(1024).optional(),
  version: z.string().optional(),
});
export type TerminalStepRun = z.infer<typeof terminalStepRunSchema>;

/**
 * How a run ended, as the computer that opened it read its private folder:
 * the command's exit status and the end of its output, or why nothing ran.
 */
export const terminalStepResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ran"),
    exit: z.number().int(),
    output: z.string().max(TERMINAL_OUTPUT_CHARS),
  }),
  z.object({
    status: z.literal("not-run"),
    reason: z.enum(["declined", "closed", "folder-missing", "folder-version", "folder-edits"]),
    /** What the folder was at, for a folder off its version. */
    head: z.string().max(64).optional(),
  }),
  z.object({ status: z.literal("no-terminal") }),
  z.object({ status: z.literal("unknown") }),
]);
export type TerminalStepResult = z.infer<typeof terminalStepResultSchema>;

export const terminalStepOrders = {
  [TERMINAL_STEP_ORDER]: {
    effect: "change",
    request: z.tuple([terminalStepRunSchema]),
    response: terminalStepResultSchema,
  },
} as const;

/** The last `TERMINAL_OUTPUT_LINES` lines of `output`, within `TERMINAL_OUTPUT_CHARS`. */
export function outputTail(output: string): string {
  const lines = output.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const tail = lines.slice(-TERMINAL_OUTPUT_LINES).join("\n");
  return tail.length > TERMINAL_OUTPUT_CHARS ? tail.slice(-TERMINAL_OUTPUT_CHARS) : tail;
}

/** The host op the step's Run with password button carries (`PasswordStepPress` as JSON). */
export const PASSWORD_STEP_OP = "run-step-password" as const;
export const passwordStepPressSchema = z.object({
  task: z.string().min(1),
  generation: z.number().int().positive(),
  /** A one-time pass for this generation, spent by the run it starts. */
  pass: z.string().min(1).max(64),
  /** The Mac and Linux computers the step names, by name; one too old says so at the press. */
  computers: z.array(z.object({ id: computerId, name: z.string() })).min(1),
});
export type PasswordStepPress = z.infer<typeof passwordStepPressSchema>;

/** The longest account password a step's run carries, in characters. */
export const STEP_PASSWORD_MAX = 1_024;

/** One line: sudo reads up to a break, and the rest would be left on its input. */
const stepPasswordSchema = z
  .string()
  .min(1)
  .max(STEP_PASSWORD_MAX)
  .regex(/^[^\r\n]*$/);

/**
 * Run with password (`inf:cards:step-password`): the card's pass and the
 * password, in their own request, never a card choice.
 */
export const passwordStepInputSchema = z.strictObject({
  task: z.string().min(1).max(128),
  generation: z.number().int().positive(),
  pass: z.string().min(1).max(64),
  computer: computerId,
  password: stepPasswordSchema,
});
export type PasswordStepInput = z.infer<typeof passwordStepInputSchema>;
/** Whether the run started, and the host's words for the card when it did not. */
export const passwordStepAnswerSchema = z.strictObject({
  started: z.boolean(),
  words: z.string().optional(),
});
export type PasswordStepAnswer = z.infer<typeof passwordStepAnswerSchema>;

/**
 * The secret order the home sends a Mac or Linux computer that runs work to
 * run an administrator step there under sudo (`administrator-step.md`).
 */
export const ADMINISTRATOR_STEP_ORDER = "inf:computer:administrator-step";
export const administratorStepRunSchema = terminalStepRunSchema.extend({
  password: stepPasswordSchema,
});
export type AdministratorStepRun = z.infer<typeof administratorStepRunSchema>;

/**
 * How an administrator run ended. Nothing ran for `not-run`: sudo refused the
 * password (`wrong-password`) or the account (`not-admin`), sudo itself
 * failed, or the folder was not ready.
 */
export const administratorStepResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ran"),
    exit: z.number().int(),
    output: z.string().max(TERMINAL_OUTPUT_CHARS),
  }),
  z.object({
    status: z.literal("not-run"),
    reason: z.enum([
      "wrong-password",
      "not-admin",
      "sudo-failed",
      "local-yes",
      "folder-missing",
      "folder-version",
      "folder-edits",
    ]),
    /** What the folder was at, for a folder off its version; sudo's last words for its failure. */
    head: z.string().max(64).optional(),
    said: z.string().max(400).optional(),
  }),
  z.object({ status: z.literal("unknown") }),
]);
export type AdministratorStepResult = z.infer<typeof administratorStepResultSchema>;

export const administratorStepOrders = {
  [ADMINISTRATOR_STEP_ORDER]: {
    effect: "change",
    request: z.tuple([administratorStepRunSchema]),
    response: administratorStepResultSchema,
  },
} as const;

/** An administrator step card's password press: the button that runs it and what it names. */
export function stepPasswordPress(card: {
  author: string;
  actions: readonly { id: string; effect?: unknown }[];
}): (PasswordStepPress & { actionId: string }) | undefined {
  if (card.author !== "firstmate") return undefined;
  for (const action of card.actions) {
    const effect = action.effect as { kind?: unknown; op?: unknown; arg?: unknown } | undefined;
    if (effect?.kind !== "host" || effect.op !== PASSWORD_STEP_OP || typeof effect.arg !== "string")
      continue;
    try {
      const press = passwordStepPressSchema.safeParse(JSON.parse(effect.arg));
      if (press.success) return { ...press.data, actionId: action.id };
    } catch {
      return undefined;
    }
  }
  return undefined;
}
