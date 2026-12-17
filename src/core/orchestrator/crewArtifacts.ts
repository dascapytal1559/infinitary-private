import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { LOCAL_MACHINE_ID, type SessionBinding } from "../session/session";
import type { TaskRuntime } from "./crewRuntime";
import type { CrewmateSpec } from "./crewSession";
import type { CrewSupervisorOptions } from "./crewSupervisorOptions";

/**
 * The gate a Claude crewmate's Artifact calls pass on this Mac
 * (docs/claude-client.md, "Claude artifacts publish from one account"). A
 * call on the saved account runs. A call on another publishes nothing: the
 * task moves to the saved account at the end of this turn, through the
 * account switch it queues (`TaskMoves.runQueuedAccountSwitch`), and the
 * line queued here tells it, once it is there, to call again. The saved
 * account's own state decides the rest (`ArtifactAccount.decide`).
 */
export function crewArtifacts(
  options: Pick<CrewSupervisorOptions, "artifactAccount" | "inbox">,
  task: Pick<TaskRuntime, "id" | "turn">,
  crewmate: Pick<CrewmateSpec, "machineId" | "fenced">,
  binding: SessionBinding,
): Pick<CrewmateSpec, "artifactGate"> {
  const artifacts = options.artifactAccount;
  if (!artifacts || binding.backend !== "claude" || crewmate.fenced) return {};
  if (crewmate.machineId !== LOCAL_MACHINE_ID) return {};
  let asked = false;
  return {
    artifactGate: () => {
      const decision = artifacts.decide(task.id, binding.accountId);
      if (decision.kind === "publish") {
        asked = false;
        return { allow: true };
      }
      if (decision.kind === "refuse") return { allow: false, text: decision.text };
      artifacts.hold(task.id);
      if (!asked) {
        asked = true;
        task.turn.queueAccountSwitch({
          providerId: CLAUDE_PROVIDER_ID,
          fallbackAccountId: decision.to,
        });
        // i18n-exempt: read by the crewmate's model, never by a person
        options.inbox.enqueue(
          task.id,
          `The app moved this task to ${decision.label}, the account that publishes Claude artifacts. Call Artifact again now.`,
        );
      }
      return {
        allow: false,
        // i18n-exempt: served to the crewmate's model as a refused call
        text: `Refused: nothing was published, because Claude artifacts publish only from ${decision.label} and this task runs on another account. The app moves this task to ${decision.label} when this turn ends${decision.spent ? " and holds it there until that account's allowance resets, never handing it to another account" : ""}, then tells you to call Artifact again. Finish this turn without calling Artifact again.`,
      };
    },
  };
}
