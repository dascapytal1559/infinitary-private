import type { CrewCore } from "./crewCore";
import type { SteerDelivery, SteerSource } from "./crewRuntime";
import { renderWake, type TypedWake } from "./wakes";

/** What `CrewSteer` lends its rule events. */
export type RuleEventHost = {
  enqueue: (taskId: string, wake: TypedWake) => number;
  record: (
    taskId: string,
    message: string,
    source: SteerSource,
    outcome: SteerDelivery,
    inboxId: number,
  ) => void;
  tellBacklog: (taskId: string, news: string) => void;
};

/** `core` is read late: `CrewSteer` builds this in a field initializer. */
export function ruleEventSteers(core: () => CrewCore, host: RuleEventHost) {
  return {
    /**
     * A later event for a task an automation rule started (docs/automation.md,
     * "A rule that starts a task"), recorded on its lane inside the write that
     * records the rule's run: the row and its timeline line alone, since the
     * write may yet be taken back.
     */
    recordEvent(taskId: string, wake: TypedWake): void {
      core().options.tasks.turns.endIdle(taskId);
      const id = host.enqueue(taskId, wake);
      host.record(
        taskId,
        renderWake(wake),
        { actor: "supervisor", via: "supervision", decision: null, cardId: null },
        core().options.tasks.get(taskId)?.status === "active" ? "recorded-held" : "recorded-queued",
        id,
      );
    },

    /**
     * Once that write is kept: its conversation takes the event now, steered
     * into a running turn or as its next one. One not started yet reads it
     * after its brief, and one in the backlog keeps it until a Start, which
     * the first mate hears.
     */
    deliverEvent(taskId: string, wake: TypedWake): void {
      if (core().facts.inBacklog(taskId)) {
        host.tellBacklog(taskId, renderWake(wake));
        return;
      }
      void core().watch.sweepTaskLane(taskId, core().now());
    },
  };
}
