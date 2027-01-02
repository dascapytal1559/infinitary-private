import type { HomeUpdate } from "@shared/homeUpdate";
import * as m from "@shared/i18n/messages.generated";
import type { ForkUpdate } from "@shared/update";
import { homeRestartRun, homeUpdateLine, homeUpdateUnderWay } from "../settings/homeUpdateWords";
import type { ForkStep, ForkStepButton } from "./forkStep";

/**
 * The fork's graph of the first mate's computer on a window that controls it
 * (docs/view.md, "Updating the first mate's computer"): its one button is
 * Restart to latest, then Cancel restart until the installer there has the
 * build, and its line follows the confirmed run as the phone's does
 * (`PhoneHomeUpdate.swift`). Null without the timeline, so another copy keeps
 * the plain line and buttons.
 */
export function homeForkStep(
  update: HomeUpdate,
  facts: {
    name: string;
    /** The last check there was not answered by its checkout. */
    checkFailed: boolean;
    /** That computer stopped answering as it restarts, or has not come back since. */
    away?: "restarting" | "not-back" | undefined;
    /** Its button was pressed and waits for that computer's answer. */
    pressed?: boolean;
    /** Its question is up under the graph, with the buttons that answer it. */
    confirming?: boolean;
  },
): (ForkStep & { fork: ForkUpdate; active: boolean }) | null {
  const { fork } = update;
  if (!fork) return null;
  const { name } = facts;
  const said = (state: ForkStep["state"], headline: string, more: Partial<ForkStep> = {}) => ({
    fork,
    state,
    headline,
    problem: false,
    active: true,
    ...more,
  });
  if (facts.away === "not-back")
    return said("updating", m.viewHomeUpdateNotBack({ name }), { problem: true });
  if (facts.away === "restarting") return said("updating", m.viewHomeUpdateRestarting({ name }));

  const button = (action: ForkStepButton["action"], label: string): ForkStepButton => ({
    action,
    label,
    ...(facts.pressed ? { pending: label } : {}),
  });
  const cancel = button("later", m.updateForkRestartLater());
  const run = homeRestartRun(update);
  if (run) {
    const commit = run.target.slice(0, 7);
    const waits = { waiting: run.waitingFor ?? [], primary: cancel };
    if (run.state === "building")
      return said("building", m.viewHomeRestartBuilding({ commit, name }), {
        percent: run.percent ?? 0,
        primary: cancel,
      });
    if (run.state === "waiting")
      return said("saving", m.viewHomeRestartWaiting({ commit, name }), waits);
    if (run.state === "saving") return said("saving", m.viewHomeUpdateSaving({ name }), waits);
    return said("updating", m.viewHomeUpdateRestarting({ name }));
  }
  // A Restart pressed on that computer itself.
  if (update.step === "saving")
    return said("saving", homeUpdateLine(update, name), {
      waiting: update.waitingFor,
      primary: cancel,
    });
  if (homeUpdateUnderWay(update))
    return said(update.step === "resuming" ? "resuming" : "updating", homeUpdateLine(update, name));

  const offered: Partial<ForkStep> =
    update.restart?.ahead && !facts.confirming
      ? { primary: button("latest", m.viewHomeRestartButton()) }
      : {};
  if (facts.checkFailed)
    return said("failed", m.settingsHomeUpdateCheckFailed({ name }), { problem: true, ...offered });
  if (fork.building)
    return said(
      "building",
      m.viewHomeRestartBuilding({ commit: fork.buildingCommit ?? fork.main.commit, name }),
      offered,
    );
  const ended = update.restart?.run;
  const failed =
    ended?.state === "failed" || ended?.state === "rolled-back"
      ? (ended.problem ?? m.updateForkHeadlineFailed({ commit: ended.target.slice(0, 7) }))
      : update.step === "failed"
        ? homeUpdateLine(update, name)
        : fork.failed
          ? m.updateForkHeadlineFailed({ commit: fork.main.commit })
          : undefined;
  if (failed) return said("failed", failed, { problem: true, ...offered });
  const state = update.restart?.ahead ? "moved" : "current";
  if (ended?.state === "done")
    return said(state, m.viewHomeRestartDone({ commit: ended.target.slice(0, 7), name }), offered);
  if (ended?.state === "cancelled")
    return said(state, m.viewHomeRestartCancelled({ name }), offered);
  return { ...said(state, "", offered), active: false };
}
