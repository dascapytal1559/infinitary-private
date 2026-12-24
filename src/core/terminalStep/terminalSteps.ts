import { randomUUID } from "node:crypto";
import type { AdminSource } from "@shared/adminStep";
import type { DeviceSystem } from "@shared/devices";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { CaptainAction, StepReceipt } from "@shared/requiredActions";
import {
  type AdministratorStepResult,
  administratorCommand,
  type PasswordStepAnswer,
  type PasswordStepInput,
  type PasswordStepPress,
  type RequiredActionTerminal,
  TERMINAL_HOME_ID,
  type TerminalStepPress,
  type TerminalStepResult,
  type TerminalStepRun,
  terminalStepPressSchema,
} from "@shared/terminalStep";
import type { TypedWake } from "../orchestrator/wakes";

/** Why a press opens nothing: not the step its card shows now, or words naming what to do instead. */
export type TerminalStepRefusal = { refused: "changed" } | { refused: "words"; words: string };

/** A computer a step may open on, as the home reaches it now. */
export type TerminalStepComputer = {
  id: string;
  name: string;
  system?: DeviceSystem | undefined;
  /** False for a computer that runs work on an Infinitary from before terminal steps. */
  opens: boolean;
  /** False for one that cannot run a step with a typed password: older, or Windows. */
  administers: boolean;
  /** A Windows PC's commands carry their own elevation, so sudo never goes in front there. */
  windows: boolean;
};

export type TerminalStepsHost = {
  /** The step's task: its key, title and current captain action. */
  task: (
    id: string,
  ) => { key: string; status: string; action: CaptainAction | undefined } | undefined;
  ready: (id: string) => boolean;
  complete: (id: string, generation: number, ran: StepReceipt) => boolean;
  /** Run with password's press as the step's shown card offers it, or none. */
  passwordPress: (cardId: string) => PasswordStepPress | undefined;
  /** The words for a password order that could not be sent as it stands, or none. */
  unsendable: (computerId: string, run: TerminalStepRun, password: string) => string | undefined;
  /** Takes the step's card down while its command runs, as the click on Run in Terminal does. */
  takeDown: (id: string) => void;
  /** Runs the step under sudo on the home, or sends its secret order to a computer that runs work. */
  administer: (
    computerId: string,
    run: TerminalStepRun,
    password: string,
  ) => Promise<AdministratorStepResult>;
  /** Keeps the run still out on the step, or drops it once heard (`CaptainAction.opened`). */
  opened: (id: string, run: StepReceipt | undefined) => void;
  /** Offers the step's card again, as It failed does. */
  offerAgain: (id: string) => void;
  /** A host line in the card's thread. */
  say: (cardId: string, text: string) => void;
  computers: () => readonly TerminalStepComputer[];
  /** Whether the window that pressed stands in front of a computer, by id. */
  inFrontOf: (computerId: string) => boolean;
  /** Opens the step on the home, or sends the order to a computer that runs work. */
  open: (computerId: string, run: TerminalStepRun) => Promise<TerminalStepResult>;
  /** Tells the first mate a run that did not complete the step. */
  tell: (wake: TypedWake) => void;
};

/**
 * Run in Terminal and Run with password on a step's card (docs/required-actions.md).
 * A Run in Terminal click checks the step is the one the card
 * shows and the window stands in front of a computer it names, then opens
 * it there; how it ended goes to the step's thread, completes a terminal
 * step on exit 0, and offers any other outcome again as It failed does.
 */
export class TerminalSteps {
  /** The computer each pressed step opens on, from its click's check to its start. */
  private readonly chosen = new Map<string, string>();
  /** Steps running now, by task, so a local terminal, a password run and a paired window cannot claim the same step. */
  private readonly running = new Map<string, StepReceipt>();

  constructor(private readonly host: TerminalStepsHost) {}

  private press(arg: string | undefined): TerminalStepPress | undefined {
    let raw: unknown;
    try {
      raw = JSON.parse(arg ?? "");
    } catch {
      return undefined;
    }
    const parsed = terminalStepPressSchema.safeParse(raw);
    return parsed.success ? parsed.data : undefined;
  }

  private name(id: string): string {
    return this.host.computers().find((computer) => computer.id === id)?.name ?? id;
  }

  /**
   * Refuses a press before its card closes: `changed` for a press that is not
   * the step the card shows now, or the words to show for a window in front
   * of none of its computers (naming where to press), a computer that cannot
   * open it, or a step already running locally or over SSH.
   */
  check(arg: string | undefined, cardTaskId: string | undefined): TerminalStepRefusal | undefined {
    const press = this.press(arg);
    if (!press) return { refused: "changed" };
    const task = this.host.task(press.task);
    const action = task?.action;
    const terminal = action?.requirements.find((entry) => entry.action.terminal)?.action.terminal;
    if (
      press.task !== cardTaskId ||
      !action ||
      !terminal ||
      action.generation !== press.generation ||
      action.presentedGeneration !== press.generation ||
      !this.host.ready(press.task) ||
      terminal.on.join("\n") !== press.on.join("\n")
    )
      return { refused: "changed" };
    const open = this.running.get(press.task);
    if (open)
      return {
        refused: "words",
        words: (open.password
          ? m.cardRequiredActionPasswordRunning
          : open.ssh
            ? m.cardRequiredActionSshOpen
            : m.cardRequiredActionTerminalOpen)({
          computer: this.name(open.computer),
        }),
      };
    const here = terminal.on.find((id) => this.host.inFrontOf(id));
    if (!here)
      return {
        refused: "words",
        words: m.cardRequiredActionTerminalWhere({
          computers: terminal.on.map((id) => this.name(id)).join(", "),
        }),
      };
    const computer = this.host.computers().find((entry) => entry.id === here);
    if (!computer) return { refused: "changed" };
    if (!computer.opens)
      return {
        refused: "words",
        words: m.cardRequiredActionTerminalOlder({ computer: computer.name }),
      };
    this.chosen.set(press.task, here);
    return undefined;
  }

  /** A remote run shares the local run's exclusion, durable receipt and completion writer. */
  remote(source: Extract<AdminSource, { kind: "terminal" }>) {
    const { task, generation, card } = source;
    const action = this.host.task(task)?.action;
    const terminal = action?.requirements.find((entry) => entry.action.terminal)?.action.terminal;
    if (
      !action ||
      action.cardId !== card ||
      action.generation !== generation ||
      action.presentedGeneration !== generation ||
      !terminal?.on.includes(TERMINAL_HOME_ID) ||
      action.opened ||
      this.chosen.has(task) ||
      this.running.has(task) ||
      !this.host.ready(task)
    )
      return undefined;
    return {
      // Nothing on the SSH path adds sudo: the script only primes sudo's timestamp for the command to use.
      terminal: terminal.administrator
        ? { ...terminal, command: administratorCommand(terminal.command) }
        : terminal,
      start: (runId: string) => {
        const receipt = { runId, computer: TERMINAL_HOME_ID, ssh: true } as const;
        this.running.set(task, receipt);
        this.host.opened(task, receipt);
        return (exit: number | null) => {
          this.running.delete(task);
          const current = this.host.task(task)?.action;
          if (current?.opened?.runId !== runId) return;
          if (current.generation !== generation || current.cardId !== card) {
            this.host.opened(task, undefined);
            return;
          }
          this.heard(
            task,
            action,
            generation,
            receipt,
            exit === null ? { status: "unknown" } : { status: "ran", exit, output: "" },
          );
        };
      },
    };
  }

  /**
   * Run with password on a step's card (docs/required-actions.md, "Run with
   * password"): from any window that draws the field, with the shown card's
   * one-time pass. It answers once the run is under way; the card comes down
   * with it, which spends the pass, and comes back with the outcome.
   */
  runWithPassword(input: PasswordStepInput): PasswordStepAnswer {
    // Read apart, so no callback that outlives the press keeps the password.
    const { task: taskId, computer: computerId, generation, pass } = input;
    const task = this.host.task(taskId);
    const action = task?.action;
    const terminal = action?.requirements.find((entry) => entry.action.terminal)?.action.terminal;
    const press = action ? this.host.passwordPress(action.cardId) : undefined;
    const gone = { started: false, words: m.cardRequiredActionPasswordChanged() };
    if (
      !task ||
      !action ||
      !terminal?.administrator ||
      !press ||
      press.task !== taskId ||
      press.pass !== pass ||
      press.generation !== generation ||
      action.generation !== generation ||
      action.presentedGeneration !== generation ||
      !this.host.ready(taskId) ||
      !terminal.on.includes(computerId) ||
      !press.computers.some((offered) => offered.id === computerId)
    )
      return gone;
    const open = this.running.get(taskId);
    if (open)
      return {
        started: false,
        words: (open.ssh ? m.cardRequiredActionSshOpen : m.cardRequiredActionPasswordRunning)({
          computer: this.name(open.computer),
        }),
      };
    const computer = this.host.computers().find((entry) => entry.id === computerId);
    if (!computer) return gone;
    if (!computer.administers)
      return {
        started: false,
        words: m.cardRequiredActionPasswordOlder({ computer: computer.name }),
      };
    const run = this.runOf(taskId, task.key, action, generation, terminal);
    const unsendable = this.host.unsendable(computerId, run, input.password);
    if (unsendable) return { started: false, words: unsendable };
    const receipt = { runId: run.runId, computer: computerId, password: true as const };
    this.running.set(taskId, receipt);
    this.host.takeDown(taskId);
    this.host.opened(taskId, receipt);
    this.host.say(action.cardId, m.cardRequiredActionPasswordStarted({ computer: computer.name }));
    void this.host
      .administer(computerId, run, input.password)
      .catch((): AdministratorStepResult => ({ status: "unknown" }))
      .then((result) => {
        this.running.delete(taskId);
        this.heard(taskId, action, generation, receipt, result);
      });
    return { started: true };
  }

  private runOf(
    taskId: string,
    key: string,
    action: CaptainAction,
    generation: number,
    terminal: RequiredActionTerminal,
  ): TerminalStepRun {
    return {
      runId: randomUUID(),
      task: taskId,
      generation,
      title: action.requirements[0]?.action.title ?? key,
      command: terminal.command,
      ...(terminal.folder ? { folder: terminal.folder } : {}),
      ...(terminal.version ? { version: terminal.version } : {}),
    };
  }

  /** Opens the checked press and hears how it ended. */
  async start(arg: string | undefined): Promise<void> {
    const press = this.press(arg);
    if (!press) return;
    const computerId = this.chosen.get(press.task);
    this.chosen.delete(press.task);
    const task = this.host.task(press.task);
    const action = task?.action;
    const terminal = action?.requirements.find((entry) => entry.action.terminal)?.action.terminal;
    if (!computerId || !task || !action || !terminal || action.generation !== press.generation)
      return;
    const declared = this.runOf(press.task, task.key, action, press.generation, terminal);
    // A terminal asks for the password itself, from a command with sudo in front, so a
    // computer on an Infinitary from before this takes it as any other command.
    const windows = this.host.computers().find((entry) => entry.id === computerId)?.windows;
    const run =
      terminal.administrator && !windows
        ? { ...declared, command: administratorCommand(declared.command) }
        : declared;
    const computer = this.name(computerId);
    const receipt = { runId: run.runId, computer: computerId };
    this.running.set(press.task, receipt);
    this.host.opened(press.task, receipt);
    this.host.say(action.cardId, m.cardRequiredActionTerminalOpened({ computer }));
    let result: TerminalStepResult;
    try {
      result = await this.host.open(computerId, run);
    } catch {
      result = { status: "unknown" };
    } finally {
      this.running.delete(press.task);
    }
    this.heard(press.task, action, run.generation, receipt, result);
  }

  /**
   * A run a start found still out: the app that waited for it is gone, so its
   * result can no longer arrive, and the step is offered again as unknown.
   */
  lost(taskId: string): void {
    const action = this.host.task(taskId)?.action;
    if (!action?.opened) return;
    this.heard(taskId, action, action.generation, action.opened, { status: "unknown" });
  }

  private heard(
    taskId: string,
    action: CaptainAction,
    generation: number,
    run: StepReceipt,
    result: TerminalStepResult | AdministratorStepResult,
  ): void {
    this.host.opened(taskId, undefined);
    const computer = this.name(run.computer);
    const say = (text: string) => this.host.say(action.cardId, text);
    const completes = action.requirements.every(
      (entry) => entry.action.completion.kind === "terminal",
    );
    // The captain's I ran it myself finished the step while this run was out:
    // the record keeps their word, so a run that ended says how in the thread
    // and neither completes, offers again nor wakes anyone.
    const state = this.host.task(taskId)?.action?.state;
    const finished = state === "confirmed" || state === "checked";
    if (result.status === "ran") {
      const words = run.ssh
        ? m.cardRequiredActionSshRan
        : run.password
          ? m.cardRequiredActionPasswordRan
          : m.cardRequiredActionTerminalRan;
      const line = words({ computer, exit: formatNumber(result.exit, { useGrouping: false }) });
      say(result.output ? `${line}\n\n${result.output}` : line);
      if (finished) return;
      if (result.exit === 0 && completes && this.host.complete(taskId, generation, run)) return;
      this.host.offerAgain(taskId);
      if (result.exit !== 0)
        this.tellFailed(
          taskId,
          action,
          computer,
          run.ssh
            ? { exit: result.exit, ssh: true }
            : {
                exit: result.exit,
                output: result.output,
                ...(run.password ? { password: true as const } : {}),
              },
        );
      return;
    }
    if (result.status === "not-run") {
      if (result.reason === "local-yes") {
        say(result.said ?? m.cardRequiredActionPasswordSudoFailed({ computer }));
        this.host.offerAgain(taskId);
        return;
      }
      // sudo's own answer is the person's to read on the card: a typo wakes no one.
      if (
        result.reason === "wrong-password" ||
        result.reason === "not-admin" ||
        result.reason === "sudo-failed"
      ) {
        say(
          result.reason === "wrong-password"
            ? m.cardRequiredActionPasswordWrong({ computer })
            : result.reason === "not-admin"
              ? m.cardRequiredActionPasswordNotAdmin({ computer })
              : `${m.cardRequiredActionPasswordSudoFailed({ computer })}${result.said ? `\n\n${result.said}` : ""}`,
        );
        this.host.offerAgain(taskId);
        return;
      }
      const words = {
        closed: m.cardRequiredActionTerminalClosed(),
        declined: m.cardRequiredActionTerminalDeclined(),
        "folder-missing": m.cardRequiredActionTerminalFolderMissing({ computer }),
        "folder-version": m.cardRequiredActionTerminalFolderVersion(),
        "folder-edits": m.cardRequiredActionTerminalFolderEdits(),
      }[result.reason];
      say(words);
      if (finished) return;
      this.host.offerAgain(taskId);
      // The person's own no needs nothing from the first mate; a folder that is not ready does.
      if (result.reason !== "closed" && result.reason !== "declined")
        this.tellFailed(taskId, action, computer, {
          refused: result.reason,
          ...(run.password ? { password: true as const } : {}),
          ...(result.head ? { head: result.head } : {}),
        });
      return;
    }
    // Both lines tell the captain what to do next, which a finished step no longer asks.
    if (finished) return;
    say(
      result.status === "no-terminal"
        ? m.cardRequiredActionTerminalNoTerminal({ computer })
        : m.cardRequiredActionTerminalUnknown({ computer }),
    );
    this.host.offerAgain(taskId);
  }

  private tellFailed(
    taskId: string,
    action: CaptainAction,
    computer: string,
    outcome: (
      | { exit: number; ssh: true }
      | { exit: number; output: string }
      | { refused: string; head?: string }
    ) & { password?: true },
  ): void {
    const task = this.host.task(taskId);
    this.host.tell({
      facts: {
        kind: "terminal-step",
        task: { id: taskId, key: task?.key ?? taskId },
        card: { id: action.cardId, title: action.requirements[0]?.action.title ?? "" },
        computer,
        ...outcome,
      },
    });
  }
}
