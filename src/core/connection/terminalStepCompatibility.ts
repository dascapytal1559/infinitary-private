import type { DeviceSystem } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import {
  administratorCommand,
  PASSWORD_STEP_OP,
  TERMINAL_HOME_ID,
  TERMINAL_STEP_OP,
  terminalStepPressSchema,
} from "@shared/terminalStep";
import { hostPlatform } from "../platform";
import { contractChange, listsChange } from "./contractChanges";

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
 * draws the password field, as a Mac window or a phone does.
 */
export type TerminalStepReads = {
  reads: boolean;
  here: readonly string[];
  administrator: boolean;
  password: boolean;
};

/**
 * What a window reads of a terminal step, from the client it is. The computers
 * it stands in front of, for Run in Terminal (docs/required-actions.md, "A
 * step that runs in your terminal"): the home's own window and a view on the
 * home's Mac stand in front of the home; a paired window, of its own
 * computer; a phone, of none. The password field is drawn by a Mac window or
 * a phone that lists `administrator-step`.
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
    password: administrator && (client.phone === true ? !local : mac),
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

function shown(action: StepAction, reads: TerminalStepReads): boolean {
  if (action.effect?.op === PASSWORD_STEP_OP) return reads.password;
  if (action.effect?.op !== TERMINAL_STEP_OP) return true;
  if (!reads.reads) return false;
  let press: unknown;
  try {
    press = JSON.parse(String(action.effect.arg ?? ""));
  } catch {
    return false;
  }
  const parsed = terminalStepPressSchema.safeParse(press);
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
