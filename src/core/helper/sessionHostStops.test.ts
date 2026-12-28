import { placedStateSchema } from "@shared/work";
import { expect, it } from "vitest";
import { model, placed, sessionHostHooks, TASK } from "../../../tests/helpers/sessionHostWorld";
import { CLAUDE_CONTROL_PROFILE } from "../claude/claudeQueryCore";
import { PlacedSession, type PlacedSessionLink } from "../placed/placedSession";
import { taskStopsCommand } from "../tasks/taskStops";
import { PlacedTasks } from "./placedTasks";

sessionHostHooks();

// INF-1325's goal, point 3: the first mate's wake names the task's stops by
// label. They are saved on the computer that runs the task, so it tells the
// home their labels, never their commands (`registered-stops.md`).
it("tells the home the labels of the stops a task registered on a computer that runs work", async () => {
  const at = await placed();
  await at.open();
  const { root } = new PlacedTasks(at.dataDir).ensure(TASK);
  taskStopsCommand(root, Date.now).add({ label: "the test simulator", command: "true" });
  model([{ text: "Done." }]);
  await at.order("inf:session:prompt", [{ orderId: "go:1", task: TASK, text: "Go." }]);
  await at.ended(1);
  const ended = at.home.events.at(-1)?.event;
  if (ended?.type !== "turn_ended") throw new Error("The turn did not end.");
  const state = placedStateSchema.parse(ended.state);
  expect(state.stops).toEqual(["the test simulator"]);

  const link = { task: TASK, backend: "pi", recordDir: "/tmp/t-1" } as PlacedSessionLink;
  const session = new PlacedSession(link, CLAUDE_CONTROL_PROFILE, state);
  expect(session.registeredStops()).toEqual(["the test simulator"]);
});
