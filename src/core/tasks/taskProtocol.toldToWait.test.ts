import { taskBoardSchema, taskDetailSchema } from "@shared/tasks";
import { expect, it } from "vitest";
import { taskProtocolFixture } from "../../../tests/helpers/taskProtocol";
import { seedTask } from "./seedTask";

/**
 * The captain's approved status plan: a task told to wait says so in a typed,
 * dated field on its board row, where a panel had to match the words of the
 * timeline note. Told to wait is work in the backlog that the captain put
 * there, or that the first mate recorded they asked to hold.
 */

const MINUTE = 60_000;

function board() {
  const f = taskProtocolFixture();
  const unstarted = (id: string, title: string, startPolicy: "on-request" | "when-ready") =>
    seedTask(f.tasks, { id, title, status: "queued", startPolicy });
  // Parsed as a window or panel receives it, so a field the contract lacks is dropped here too.
  const since = (id: string) => {
    const row = taskBoardSchema.parse(f.protocol.board()).tasks.find((task) => task.id === id);
    if (!row) throw new Error(`No row ${id}`);
    return row.toldToWaitSince;
  };
  return { ...f, unstarted, since };
}

it("dates a wait the first mate recorded the captain asked for, until the task is queued", () => {
  const { tasks, protocol, tick, unstarted, since } = board();
  unstarted("relay", "Get the old Virginia relay stopped", "on-request");
  unstarted("logs", "Trim the relay's logs", "on-request");
  expect(since("relay")).toBeUndefined();

  const told = tick(11 * MINUTE);
  expect(tasks.starts.declareCaptainStop("relay", "firstmate").ok).toBe(true);
  tick(MINUTE);
  tasks.note("relay", "Read the relay's bill.", { actor: "firstmate", news: false });
  expect(since("relay")).toBe(told);
  expect(taskDetailSchema.parse(protocol.detail("relay")).toldToWaitSince).toBe(told);
  // On request alone is no wait the captain asked for.
  expect(since("logs")).toBeUndefined();

  tick(MINUTE);
  expect(tasks.starts.setQueued("relay", "queue-task", { actor: "captain" }).ok).toBe(true);
  expect(since("relay")).toBeUndefined();
});

it("dates the captain's own move to the backlog, of unstarted and started work, and no one else's", () => {
  const { tasks, tick, unstarted, since } = board();
  for (const by of ["captain", "firstmate"] as const) {
    unstarted(`${by}-unstarted`, "Rotate the relay's certificate", "when-ready");
    seedTask(tasks, { id: `${by}-started`, title: "Move the relay to Tokyo", status: "idle" });
  }
  const moved = tick(5 * MINUTE);
  for (const by of ["captain", "firstmate"] as const)
    for (const work of ["unstarted", "started"])
      expect(
        tasks.starts.setQueued(`${by}-${work}`, "unqueue-task", {
          actor: by,
          reason: "the new relay goes first",
        }),
      ).toEqual({ ok: true, changed: true });
  expect(since("captain-unstarted")).toBe(moved);
  expect(since("captain-started")).toBe(moved);
  expect(since("firstmate-unstarted")).toBeUndefined();
  expect(since("firstmate-started")).toBeUndefined();

  // Started work the first mate parked takes the captain's ask later, dated from the ask.
  const asked = tick(MINUTE);
  expect(tasks.starts.declareCaptainStop("firstmate-started", "firstmate").ok).toBe(true);
  expect(since("firstmate-started")).toBe(asked);
  expect(tasks.starts.leaveBacklog("firstmate-started", { actor: "captain" })).toBe(true);
  expect(since("firstmate-started")).toBeUndefined();
});

it("ends the wait once the work it was held behind closes", () => {
  const { tasks, tick, unstarted, since } = board();
  seedTask(tasks, { id: "replacement", title: "Start our own relay", status: "idle" });
  unstarted("relay", "Get the old Virginia relay stopped", "on-request");
  tasks.graph.link("replacement", "relay", "blocks", "firstmate");
  const told = tick(MINUTE);
  tasks.starts.declareCaptainStop("relay", "firstmate");
  expect(since("relay")).toBe(told);
  tick(MINUTE);
  tasks.close("replacement", { status: "done", reason: "finished", actor: "firstmate" });
  tasks.starts.endCaptainHold("relay");
  expect(since("relay")).toBeUndefined();
});
