import type { DeviceSignIns } from "../devices/deviceSignIns";
import type { CoreEventSink } from "../events";
import type { TaskPlacement } from "../orchestrator/taskPlacement";
import type { HomeRouting } from "../routing/homeRouting";
import type { PlacedWorkScores } from "../routing/placedWork";
import { LOCAL_MACHINE_ID } from "../session/session";
import type { TaskService } from "../tasks/taskService";
import { AccountScores } from "./accountScores";

/** The home's one `AccountScores`, over its routing, every computer's sign-ins and the task record. */
export function startHomeAccountScores({
  homeRouting,
  placedWork,
  deviceSignIns,
  supervisor,
  tasks,
  emit,
  now,
}: {
  homeRouting: Pick<HomeRouting, "selectors" | "slots">;
  placedWork: PlacedWorkScores;
  deviceSignIns: Pick<DeviceSignIns, "view">;
  supervisor: { placement: Pick<TaskPlacement, "ladderChoice"> };
  tasks: Pick<TaskService, "onChange">;
  emit: CoreEventSink;
  now: () => number;
}): AccountScores {
  const scores = new AccountScores({
    selectors: homeRouting.selectors,
    placedWork,
    computers: () =>
      deviceSignIns
        .view()
        .map(({ deviceId, reach }) => ({ deviceId, inReach: reach === "in-reach" })),
    placements: () => homeRouting.slots.placements(),
    modelFor: (deviceId, shape) =>
      supervisor.placement.ladderChoice(deviceId ?? LOCAL_MACHINE_ID, shape),
    changed: (snapshot) => emit("inf:quota", snapshot),
    now,
  });
  tasks.onChange(() => scores.tasksMoved());
  return scores;
}
