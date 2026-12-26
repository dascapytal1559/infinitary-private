import { channelIn, type Spelling } from "@shared/codeNames";
import type { DeviceSystem } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import {
  administratorCommand,
  PASSWORD_STEP_OP,
  passwordStepPressSchema,
  TERMINAL_HOME_ID,
  TERMINAL_STEP_OP,
  terminalStepPressSchema,
} from "@shared/terminalStep";
import { hostPlatform } from "../platform";
import { contractChange, listsChange } from "./contractChanges";
import { type JournalEntry, pushFrameIn } from "./journal";

/** A step that runs in the captain's terminal (`terminal-step.md`). */
export const TERMINAL_STEP = contractChange("terminal-step");
/** An administrator step's password on its card (`administrator-step.md`). */
export const ADMINISTRATOR_STEP = contractChange("administrator-step");

/**
 * What a window reads of a terminal step: whether it lists the change, and
 * the computers it stands in front of (the home's own window and a view on
 * the same Mac stand in front of the home; a paired window, of its own
 * computer). Run in Terminal shows only where it would open. `administrator`
 * is whether it lists `administrator-step`, and `password` whether it also
 * draws the password field: `without-home` only on a step that does not name
 * the home, since Run over SSH reaches no other computer.
 */
export type TerminalStepReads = {
  reads: boolean;
  here: readonly string[];
  administrator: boolean;
  password: boolean | "without-home";
};

/**
 * What a window reads of a terminal step, from the client it is. The computers
 * it stands in front of, for Run in Terminal (docs/required-actions.md, "A
 * step that runs in your terminal"): the home's own window and a view on the
 * home's Mac stand in front of the home; a paired window, of its own
 * computer; a phone, of none. The password field is drawn by a Mac window or
 * a phone that lists `administrator-step`. A Mac window on another computer
 * has Run over SSH for a step that names the home, so it draws the field only
 * on a step that does not: one way for one job.
 */
export function terminalReadsOf(
  client: {
    device: { id: string; onThisMac?: boolean };
    changes: readonly string[] | undefined;
    phone?: boolean;
    helloSystem?: DeviceSystem | undefined;
  },
  local: boolean,
): TerminalStepReads {
  const here = client.phone
    ? []
    : local || client.device.onThisMac
      ? [TERMINAL_HOME_ID, ...(local ? [] : [client.device.id])]
      : [client.device.id];
  const administrator = local || listsChange(client.changes, ADMINISTRATOR_STEP);
  const mac = local ? hostPlatform() === "darwin" : client.helloSystem === "macos";
  return {
    reads: local || listsChange(client.changes, TERMINAL_STEP),
    here,
    administrator,
    password:
      administrator &&
      (client.phone === true
        ? !local
        : mac && (local || client.device.onThisMac === true || "without-home")),
  };
}

// A step's `terminal` and a captain action's `ran` and `opened` are objects, and JSON.stringify writes no spaces.
const MARKS = [
  TERMINAL_STEP_OP,
  PASSWORD_STEP_OP,
  "data-inf-administrator",
  '"terminal":{',
  '"ran":{',
  '"opened":{',
];

/** Whether a serialized frame may hold anything this window reads differently. */
export function carriesTerminalStep(text: string): boolean {
  return MARKS.some((mark) => text.includes(mark));
}

type StepAction = { effect?: { op?: unknown; arg?: unknown }; default?: boolean };

function pressOf(action: StepAction): unknown {
  try {
    return JSON.parse(String(action.effect?.arg ?? ""));
  } catch {
    return undefined;
  }
}

function shown(action: StepAction, reads: TerminalStepReads): boolean {
  if (action.effect?.op === PASSWORD_STEP_OP) {
    if (reads.password !== "without-home") return reads.password;
    const press = passwordStepPressSchema.safeParse(pressOf(action));
    return press.success && press.data.computers.every(({ id }) => id !== TERMINAL_HOME_ID);
  }
  if (action.effect?.op !== TERMINAL_STEP_OP) return true;
  if (!reads.reads) return false;
  const parsed = terminalStepPressSchema.safeParse(pressOf(action));
  return parsed.success && parsed.data.on.some((id) => reads.here.includes(id));
}

/** A card's body with each administrator command read with sudo in front, and no note of it. */
function withSudo(body: string): string {
  return body
    .replace(
      /<figure data-inf-terminal-command data-inf-administrator="([^"]*)"([^>]*)><pre class="inf-mono">[^<]*<\/pre>/g,
      '<figure data-inf-terminal-command$2><pre class="inf-mono">$1</pre>',
    )
    .replace(/<p data-inf-administrator-note[^>]*>[^<]*<\/p>/g, "");
}

/**
 * `value` as this window reads it: Run in Terminal only where it would open,
 * Run with password only where its field is drawn, an administrator command
 * with sudo in front for a window from before `administrator-step`, and for
 * a window from before terminal steps each as a step the captain confirms by
 * hand, its command the last instruction. A part with nothing to change comes
 * back as the same object, so a reply without a terminal step costs one walk
 * and no copy.
 */
export function terminalStepFor(value: unknown, reads: TerminalStepReads): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    let lostDefault = false;
    let kept: unknown[] = [];
    for (const item of value) {
      if (item && typeof item === "object" && !shown(item as StepAction, reads)) {
        changed = true;
        lostDefault ||= (item as StepAction).default === true;
        continue;
      }
      const next = terminalStepFor(item, reads);
      if (next !== item) changed = true;
      kept.push(next);
    }
    // Where the password button led the card, Run in Terminal leads it instead.
    if (lostDefault)
      kept = kept.map((item) =>
        (item as StepAction).effect?.op === TERMINAL_STEP_OP
          ? { ...(item as object), variant: "primary", default: true }
          : item,
      );
    return changed ? kept : value;
  }
  if (!value || typeof value !== "object") return value;
  let object = value as Record<string, unknown>;
  for (const [key, inner] of Object.entries(object)) {
    const next =
      key === "body" && typeof inner === "string" && !reads.administrator
        ? inner.includes("data-inf-administrator")
          ? withSudo(inner)
          : inner
        : terminalStepFor(inner, reads);
    if (next !== inner) object = { ...object, [key]: next };
  }
  const declared = object.terminal as { command?: unknown; administrator?: unknown } | undefined;
  // A window that cannot run the step either reads the command with sudo in front, since it ends up as an instruction to copy.
  if ((!reads.administrator || !reads.reads) && declared?.administrator === true) {
    const { administrator: _root, ...rest } = declared;
    object = {
      ...object,
      terminal: { ...rest, command: administratorCommand(String(declared.command)) },
    };
  }
  if (reads.reads) return object;
  const completion = object.completion as { kind?: unknown } | undefined;
  if (
    object.terminal &&
    typeof object.terminal === "object" &&
    Array.isArray(object.instructions)
  ) {
    const { terminal, ...rest } = object;
    const command = (terminal as { command?: unknown }).command;
    return {
      ...rest,
      instructions:
        typeof command === "string"
          ? [...(rest.instructions as unknown[]), command]
          : rest.instructions,
      ...(completion?.kind === "terminal"
        ? { completion: { kind: "manual", label: m.cardRequiredActionTerminalIRanIt() } }
        : {}),
    };
  }
  if (Array.isArray(object.requirements) && ("ran" in object || "opened" in object)) {
    const { ran: _ran, opened: _opened, ...rest } = object;
    return rest;
  }
  return object;
}

/**
 * Reads that rewrite every frame alike. A window from before the change
 * reads every step by hand wherever it stands; a current window's frame
 * turns only on the computers it stands in front of, in any order, and on
 * whether it reads an administrator step and draws its password field.
 */
function readsKey(reads: TerminalStepReads): string {
  return JSON.stringify([
    reads.reads,
    reads.administrator,
    reads.password,
    reads.reads ? [...reads.here].sort() : [],
  ]);
}

/** A frame parsed from its text with its terminal steps as this window reads them. */
function parsedFor(text: string, reads: TerminalStepReads): { text: string; unchanged: boolean } {
  const frame = JSON.parse(text);
  const payload = terminalStepFor(frame.payload, reads);
  // The text is JSON.stringify's own, so writing the same payload again gives the same bytes.
  if (payload === frame.payload) return { text, unchanged: true };
  return { text: JSON.stringify({ ...frame, payload }), unchanged: false };
}

/** Per kept push, the reads whose rewrite left its payload as it was, so a later catch-up skips the parse. */
const unchangedReads = new WeakMap<JournalEntry, Set<string>>();

/**
 * One numbered push's frames with their terminal steps as each window reads
 * them. A whole board can run to tens of megabytes, so parsing and writing
 * it again for every window would stall the home: a window whose frame
 * `cardPushFor` left as the journal wrote it is rewritten from `held`, the
 * payload object the push was recorded from and its Activity stamp
 * (`feed-push-stamp.md`), once per distinct set of
 * reads, and gets the journal's own text when that rewrite changes nothing.
 * Without `held`, as in catch-up, such a frame is parsed once per window,
 * unless a window with the same reads already found nothing to change. A
 * frame `cardPushFor` rewrote for one window is still parsed for that window.
 */
export function terminalStepFrames(
  entry: JournalEntry,
  held?: { payload: unknown; changesFeed?: true },
): (text: string, spelling: Spelling, reads: TerminalStepReads) => string {
  const kept = unchangedReads.get(entry) ?? new Set<string>();
  unchangedReads.set(entry, kept);
  const plain = new Map<Spelling, { text: string; marked: boolean }>();
  const walked = new Map<string, unknown>();
  const written = new Map<string, string>();
  return (text, spelling, reads) => {
    let journal = plain.get(spelling);
    if (!journal) {
      const spelled = pushFrameIn(entry, spelling);
      journal = { text: spelled, marked: carriesTerminalStep(spelled) };
      plain.set(spelling, journal);
    }
    if (text !== journal.text)
      return carriesTerminalStep(text) ? parsedFor(text, reads).text : text;
    if (!journal.marked) return text;
    const key = readsKey(reads);
    if (kept.has(key)) return text;
    const writtenKey = `${spelling} ${key}`;
    const done = written.get(writtenKey);
    if (done !== undefined) return done;
    const channel = channelIn(entry.channel, spelling);
    const head = `{"t":"push","seq":${entry.seq},"channel":${JSON.stringify(channel)},"payload":`;
    let read: string;
    if (held && text.startsWith(head)) {
      if (!walked.has(key)) walked.set(key, terminalStepFor(held.payload, reads));
      const payload = walked.get(key);
      if (payload === held.payload) {
        kept.add(key);
        return text;
      }
      read = JSON.stringify({
        t: "push",
        seq: entry.seq,
        channel,
        payload,
        ...(held.changesFeed ? { changesFeed: true } : {}),
      });
    } else {
      const parsed = parsedFor(text, reads);
      if (parsed.unchanged) {
        kept.add(key);
        return text;
      }
      read = parsed.text;
    }
    written.set(writtenKey, read);
    return read;
  };
}
