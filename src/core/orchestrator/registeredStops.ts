import { join } from "node:path";
import { LOCAL_MACHINE_ID } from "../session/session";
import { readStops } from "../tasks/taskStops";
import type { CrewCore } from "./crewCore";
import type { TaskRuntime } from "./crewRuntime";

/** The stops an open task keeps, by label, for a wake to name. */
export type RegisteredStops = {
  stops: string[];
  /** The computer they are on, when it told none of their labels (`registered-stops.md`). */
  unreadOn?: string;
};

/**
 * The labels of a task's registered stops (docs/leftover-programs.md,
 * "Registering a stop"): read from its folder here, or as the computer that
 * runs it last told them with its conversation's state.
 */
export function registeredStops(core: CrewCore, task: TaskRuntime): RegisteredStops {
  const machine = core.facts.machineOf(task.id);
  if (machine === LOCAL_MACHINE_ID) {
    const folder = join(core.options.paths.crewmatesDir, task.id);
    return { stops: readStops(folder).stops.map((stop) => stop.label) };
  }
  const told = task.session?.registeredStops?.();
  // i18n-exempt: served to the first mate, never shown to a person
  const unreadOn = core.moves.computerName(machine) ?? "another computer";
  return told ? { stops: [...told] } : { stops: [], unreadOn };
}
