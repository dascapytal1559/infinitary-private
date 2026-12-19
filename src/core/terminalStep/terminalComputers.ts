import type { CaptainAction, RequiredAction } from "@shared/requiredActions";
import { type TerminalComputer, unknownComputersRefusal } from "@shared/terminalStep";

/**
 * The computers a terminal step may name, as the home's device list holds
 * them (docs/required-actions.md, "A step that runs in your terminal"). Unset,
 * as in a test with no devices, a step's computers are read only for their shape.
 */
export class TerminalComputerList {
  private computers: (() => readonly TerminalComputer[]) | undefined;

  set(computers: () => readonly TerminalComputer[]): void {
    this.computers = computers;
  }

  /** A computer's name, or its id when the home no longer knows it. */
  name(id: string): string {
    return this.computers?.().find((computer) => computer.id === id)?.name ?? id;
  }

  /** The named computers a typed password can run a command on: a Mac or a Linux computer. */
  passwordComputers(on: readonly string[]): { id: string; name: string }[] {
    const known = this.computers?.() ?? [];
    return on.flatMap((id) => {
      const computer = known.find((entry) => entry.id === id);
      return computer?.system === "macos" || computer?.system === "linux"
        ? [{ id, name: computer.name }]
        : [];
    });
  }

  /** Why a declared step cannot be offered as written, or undefined when it can. */
  refusal(action: RequiredAction): string | undefined {
    if (action.completion.kind === "terminal" && !action.terminal)
      // i18n-exempt: a refusal served to the model stays English
      return `Required action ${action.id}: completion terminal needs the step's terminal command; declare terminal {command, on}, or use manual completion.`;
    const computers = action.terminal ? this.computers?.() : undefined;
    if (!action.terminal || !computers) return undefined;
    const unknown = unknownComputersRefusal(action.id, action.terminal.on, computers);
    if (unknown || !action.terminal.administrator) return unknown;
    const windows = computers.filter(
      (computer) => computer.system === "windows" && action.terminal?.on.includes(computer.id),
    );
    return windows.length
      ? // i18n-exempt: a refusal served to the model stays English
        `Required action ${action.id}: administrator is for Mac and Linux computers, and ${windows.map((computer) => computer.name).join(", ")} is a Windows PC. Leave administrator out and let the command carry its own elevation, or declare a separate step for that computer.`
      : undefined;
  }
}

/**
 * Whether `mode` may finish the captain's action: their own confirmation
 * finishes manual and terminal steps it was presented for, a typed
 * observation finishes device versions, and a run the captain started with
 * Return or their password that exited 0 (`ran`) finishes terminal steps.
 */
export function completionAllowed(
  action: CaptainAction,
  generation: number,
  mode: "confirmed" | "checked" | "ran",
  ran: { runId: string; computer: string } | undefined,
): boolean {
  const kinds = action.requirements.map((requirement) => requirement.action);
  if (mode === "ran")
    return !!ran && kinds.every((step) => step.completion.kind === "terminal" && !!step.terminal);
  if (mode === "checked") return kinds.every((step) => step.completion.kind === "device-version");
  return (
    action.presentedGeneration === generation &&
    kinds.every((step) => step.completion.kind === "manual" || step.completion.kind === "terminal")
  );
}
