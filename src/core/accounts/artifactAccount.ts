/**
 * The one Claude account that publishes Claude artifacts
 * (docs/claude-client.md, "Claude artifacts publish from one account").
 *
 * The vault saves the account once by its id (`AccountVault.artifactAccount`):
 * no name or id is written in the code. A call on that account runs. A call
 * on another moves its task to the saved account between turns, with its
 * conversation, through the account switch (`switchTaskAccount`); the task
 * stays there, waiting for its reset when the allowance is spent, and is
 * never handed to another account by the run-out move, until the task ends.
 * A saved account that is removed, paused, signed out or not used on the
 * task's project refuses the call with that reason; the first mate saves
 * another on the captain's word (`account-artifact`).
 */

import type { AccountVault } from "../pi/accountVault";
import type { AccountSelector } from "../routing/accountRouter";
import type { TaskService } from "../tasks/taskService";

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
  /**
   * The held tasks' ids as saved, so a restart keeps every hold
   * (`AccountVault.artifactHolds`); `keep` saves the whole list.
   */
  held(): readonly string[];
  keep(taskIds: readonly string[]): void;
};

export type ArtifactDecision =
  | { kind: "publish" }
  | { kind: "move"; to: string; label: string; spent: boolean }
  | { kind: "refuse"; text: string };

// i18n-exempt: served to the crewmate's model as a refused call
const REASONS = {
  none: "no Claude account is saved for it.",
  removed:
    "it has been removed. Say so in your report: the first mate saves another Claude account for it on the captain's word.",
  paused: (label: string) => `${label} is paused.`,
  signedOut: (label: string) => `${label} is signed out.`,
  notHere: (label: string) => `${label} is not used on this project.`,
};

export class ArtifactAccount {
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

  /** The task asked to publish from another account: keep it on the saved one until it ends. */
  hold(taskId: string): void {
    const held = this.facts.held();
    if (!held.includes(taskId)) this.facts.keep([...held, taskId]);
  }

  /** Whether the task is kept on the saved account (`hold`). */
  holds(taskId: string): boolean {
    return this.facts.held().includes(taskId);
  }

  /** Drops the hold of every task that has ended: closed, or no longer in the record. */
  releaseEnded(isOpen: (taskId: string) => boolean): void {
    const held = this.facts.held();
    if (held.length === 0) return;
    const kept = held.filter(isOpen);
    if (kept.length !== held.length) this.facts.keep(kept);
  }
}

/**
 * Ends each hold with its task: a close or a deletion while the app runs, and
 * one that happened while it was not running, at once.
 */
export function releaseHoldsAsTasksEnd(
  artifacts: Pick<ArtifactAccount, "releaseEnded">,
  tasks: Pick<TaskService, "get" | "isClosed" | "onChange">,
): () => void {
  const open = (taskId: string) => {
    const record = tasks.get(taskId);
    return record !== undefined && !tasks.isClosed(record);
  };
  artifacts.releaseEnded(open);
  return tasks.onChange(() => artifacts.releaseEnded(open));
}

/**
 * The home's artifact account, read from its account vault and routing, with
 * each hold let go as its task ends. The fork's wiring lives here, not in
 * upstream's services.ts, which makes it with this one call (FORK.md).
 */
export function startHomeArtifactAccount(
  vault: Pick<
    AccountVault,
    "artifactAccount" | "get" | "connectedSync" | "heldSpent" | "artifactHolds" | "setArtifactHolds"
  >,
  routing: { accounts: Pick<AccountSelector, "allows" | "projectOf"> },
  tasks: Pick<TaskService, "get" | "isClosed" | "onChange">,
): ArtifactAccount {
  const artifactAccount = new ArtifactAccount({
    saved: () => vault.artifactAccount(),
    account: (accountId) => {
      const record = vault.get(accountId);
      return record
        ? {
            label: record.label,
            enabled: record.enabled,
            connected: vault.connectedSync(accountId),
            spent: vault.heldSpent(accountId),
          }
        : undefined;
    },
    allowsTask: (accountId, taskId) =>
      routing.accounts.allows(accountId, routing.accounts.projectOf(taskId)),
    held: () => vault.artifactHolds(),
    keep: (taskIds) => vault.setArtifactHolds(taskIds),
  });
  releaseHoldsAsTasksEnd(artifactAccount, tasks);
  return artifactAccount;
}

function refuse(reason: string): ArtifactDecision {
  // i18n-exempt: served to the crewmate's model as a refused call
  return {
    kind: "refuse",
    text: `Refused: Claude artifacts publish only from the artifact account, and ${reason} Nothing was published.`,
  };
}
