/**
 * The one Claude account that publishes Claude artifacts
 * (docs/claude-client.md, "Claude artifacts publish from one account").
 *
 * The vault saves the account once by its id (`AccountVault.artifactAccount`):
 * no name or id is written in the code. A call on that account runs. A call
 * on another moves its task to the saved account between turns, with its
 * conversation, through the account switch (`switchTaskAccount`); the task
 * stays there, waiting for its reset when the allowance is spent, and is
 * never handed to another account by the run-out move. A saved account that
 * is removed, paused, signed out or not used on the task's project refuses
 * the call with that reason.
 */

/** What the gate reads of one account; absent when the vault no longer has it. */
export type ArtifactAccountRow = {
  label: string;
  enabled: boolean;
  /** Undefined while no sign-in reading is on hand, which never refuses. */
  connected: boolean | undefined;
  /** A spent allowance holds the account whatever its reading says. */
  spent: boolean;
};

export type ArtifactAccountFacts = {
  /** The saved account's id, or undefined while no Claude account has ever been added. */
  saved(): string | undefined;
  account(accountId: string): ArtifactAccountRow | undefined;
  /** Whether the account's Use on allows the task's project. */
  allowsTask(accountId: string, taskId: string): boolean;
};

export type ArtifactDecision =
  | { kind: "publish" }
  | { kind: "move"; to: string; label: string; spent: boolean }
  | { kind: "refuse"; text: string };

// i18n-exempt: served to the crewmate's model as a refused call
const REASONS = {
  none: "no Claude account is saved for it.",
  removed: "it has been removed.",
  paused: (label: string) => `${label} is paused.`,
  signedOut: (label: string) => `${label} is signed out.`,
  notHere: (label: string) => `${label} is not used on this project.`,
};

export class ArtifactAccount {
  /** Tasks that asked to publish: kept on the saved account, never run-out moved. */
  private readonly held = new Set<string>();

  constructor(private readonly facts: ArtifactAccountFacts) {}

  /** What an Artifact call by `taskId`, running on `accountId`, does. */
  decide(taskId: string, accountId: string | null): ArtifactDecision {
    const saved = this.facts.saved();
    if (!saved) return refuse(REASONS.none);
    const row = this.facts.account(saved);
    if (!row) return refuse(REASONS.removed);
    if (!row.enabled) return refuse(REASONS.paused(row.label));
    if (row.connected === false) return refuse(REASONS.signedOut(row.label));
    if (!this.facts.allowsTask(saved, taskId)) return refuse(REASONS.notHere(row.label));
    if (accountId === saved) return { kind: "publish" };
    return { kind: "move", to: saved, label: row.label, spent: row.spent };
  }

  /** The saved account's id (`ArtifactAccountFacts.saved`). */
  savedId(): string | undefined {
    return this.facts.saved();
  }

  /** The task asked to publish from another account: keep it on the saved one from now on. */
  hold(taskId: string): void {
    this.held.add(taskId);
  }

  /** Whether the task is kept on the saved account (`hold`). */
  holds(taskId: string): boolean {
    return this.held.has(taskId);
  }
}

function refuse(reason: string): ArtifactDecision {
  // i18n-exempt: served to the crewmate's model as a refused call
  return {
    kind: "refuse",
    text: `Refused: Claude artifacts publish only from the artifact account, and ${reason} Nothing was published.`,
  };
}
