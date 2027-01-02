import { formatDate, formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { UpdateStatus } from "@shared/update";
import { UPDATE_WORDS, UPDATE_WORK_WORDS } from "@shared/updateWords";
import type { UpdateStepAction, UpdateStepPresses } from "./updateStep";

/**
 * The fork's update notice and Version row (FORK.md, "Updating itself"): a
 * headline and at most two buttons that follow the build. Build main is the
 * primary until main is built, then Restart is; a kept build older than
 * main adds Restart to its commit as the secondary. While work saves, Cancel
 * restart is the only button, and none shows once updating. It reads only the typed
 * status the core sends and what this window pressed, as the ladder does.
 */

export type ForkStepAction = Extract<UpdateStepAction, "build" | "install" | "later" | "check">;

/** `latest` is Restart to latest, which only a window on another computer draws (./homeForkStep.ts). */
export type ForkPartAction = ForkStepAction | "latest";

export type ForkStepButton = {
  action: ForkPartAction;
  label: string;
  /** The button reads this, unavailable, while its request runs. */
  pending?: string;
};

export type ForkStep = {
  /** A stable name for the state, for tests and the part's hook. */
  state:
    | "current"
    | "moved"
    | "building"
    | "failed"
    | "built"
    | "behind"
    | "saving"
    | "updating"
    | "resuming";
  headline: string;
  /** A problem reads as an alert in the warning colour. */
  problem: boolean;
  /** A build under way: how far, out of 100. */
  percent?: number;
  /** Saving work: each task whose running work the restart waits for. */
  waiting?: string[];
  primary?: ForkStepButton;
  secondary?: ForkStepButton;
};

const build: ForkStepButton = { action: "build", label: m.updateForkBuildMain() };

/** A commit's time as a person reads it: the clock today, the date before. */
export function forkMoment(at: number, now: number): string {
  const same = new Date(at).toDateString() === new Date(now).toDateString();
  return same
    ? formatTime(at, { hour: "numeric", minute: "2-digit" })
    : formatDate(at, { month: "short", day: "numeric" });
}

export function forkStep(
  status: UpdateStatus,
  pressed: UpdateStepPresses,
): (ForkStep & { fork: NonNullable<UpdateStatus["fork"]> }) | null {
  const fork = status.fork;
  if (!fork) return null;
  const done = (step: ForkStep) => ({ ...step, fork });
  const restart: ForkStepButton = {
    action: "install",
    label: UPDATE_WORDS.ready,
    ...(pressed.busy ? { pending: UPDATE_WORDS.ready } : {}),
  };
  const restartTo = (built: { commit: string }): ForkStepButton => ({
    action: "install",
    label: m.updateForkRestartTo({ commit: built.commit }),
    ...(pressed.busy ? { pending: UPDATE_WORDS.ready } : {}),
  });
  if (status.work?.state === "saving")
    return done({
      state: "saving",
      headline:
        status.work.until === undefined
          ? UPDATE_WORK_WORDS.saving
          : `${UPDATE_WORK_WORDS.saving} ${m.updateSavingUntil({ time: formatTime(status.work.until, { hour: "numeric", minute: "2-digit" }) })}`,
      problem: false,
      waiting: status.work.tasks,
      primary: { action: "later", label: m.updateForkRestartLater() },
    });
  if (status.work?.state === "resuming")
    return done({
      state: "resuming",
      headline: UPDATE_WORK_WORDS.resuming(status.work.tasks.length),
      problem: false,
    });
  if (status.phase === "installing")
    return done({
      state: "updating",
      headline: UPDATE_WORK_WORDS.updating,
      problem: false,
    });
  if (fork.building)
    return done({
      state: "building",
      headline: status.notice ?? UPDATE_WORDS.checking,
      problem: false,
      percent: status.percent ?? 0,
      primary: { ...build, pending: m.updateForkBuildingButton() },
    });
  const problem = pressed.problem ?? status.problem ?? null;
  if (fork.failed)
    return done({
      state: "failed",
      headline: problem ?? m.updateForkHeadlineFailed({ commit: fork.main.commit }),
      problem: true,
      primary: build,
      // A failed build of main leaves the older kept build installable, while
      // the core's `install` says one is ready.
      ...(fork.built && status.install ? { secondary: restartTo(fork.built) } : {}),
    });
  const said = problem ?? pressed.later;
  if (fork.built && fork.unbuilt === 0)
    return done({
      state: "built",
      headline: said ?? m.updateForkHeadlineBuilt({ commit: fork.built.commit }),
      problem: problem !== null,
      primary: restart,
    });
  if (fork.built)
    return done({
      state: "behind",
      headline:
        said ?? m.updateForkHeadlineBehind({ commit: fork.built.commit, count: fork.unbuilt }),
      problem: problem !== null,
      primary: build,
      secondary: restartTo(fork.built),
    });
  if (fork.behind > 0)
    return done({
      state: "moved",
      headline: said ?? m.updateForkHeadlineMoved({ count: fork.behind }),
      problem: problem !== null,
      primary: build,
    });
  return done({
    state: "current",
    headline: problem ?? m.updateSourceUpToDate({ branch: status.source?.branch ?? "main" }),
    problem: problem !== null,
  });
}
