import type { TaskBoard, TaskDetail } from "@shared/tasks";
import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The captain's ask for the thread beside a task's record (INF-1135): "we
 * should put model chip in thread so we know what intelligence we're talking
 * to."
 */

const TASK = "chart-harbour";
const RUNNING = "Claude Opus 5.5";
const NEXT = "Claude Fable 5.2";

const inThread = (selector: string) =>
  document.querySelector<HTMLElement>(`[data-record-thread] ${selector}`);
const chip = () => inThread("[data-model-chip]")?.textContent ?? null;

test("the record's thread names the model that reads what is typed there", async () => {
  await openSize();
  const home = subscribed(await seededHome());
  const board = home["inf:tasks:board"] as TaskBoard;
  const detailOf = home["inf:tasks:detail"];
  if (typeof detailOf !== "function") throw new Error("the seeded home answers its tasks' records");
  // The seeded home has no account to start it with, so the story says it started.
  const started = {
    status: "active",
    startedAt: Date.now() - 60_000,
    model: "anthropic/claude-opus-5-5",
  } as const;
  let now: Partial<TaskDetail> = { modelLabel: RUNNING };
  let seq = board.seq;
  const bridge = fakeBridge(home);
  bridge.answer("inf:tasks:thread", { lines: [], more: false, total: 0 });
  bridge.answer("inf:tasks:detail", async (...request) => ({
    ...((await detailOf(...request)) as TaskDetail),
    ...started,
    ...now,
  }));
  const change = (next: Partial<TaskDetail>) => {
    now = next;
    const row = board.tasks.find((task) => task.id === TASK);
    if (!row) throw new Error("the seeded board lists the task");
    bridge.push("inf:tasks:delta", {
      baseSeq: seq,
      seq: ++seq,
      at: Date.now(),
      upserts: [{ ...row, updatedAt: row.updatedAt + seq }],
      removed: [],
      projects: board.projects,
      links: { added: [], removed: [] },
    });
  };
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().openRecord(TASK);
  await expect.poll(chip).toBe(RUNNING);

  // A switch that waits: the running model still reads what is typed.
  change({ modelLabel: RUNNING, modelSwitch: { running: RUNNING, to: NEXT, state: "waiting" } });
  await expect
    .poll(() => document.querySelector("[data-record-model-switch]")?.textContent)
    .toContain(NEXT);
  expect(chip()).toBe(RUNNING);

  change({ modelLabel: RUNNING, modelSwitch: { running: RUNNING, to: NEXT, state: "switching" } });
  await expect.poll(chip).toBe(NEXT);

  change({ modelLabel: NEXT });
  await expect.poll(() => document.querySelector("[data-record-model-switch]")).toBeNull();
  expect(chip()).toBe(NEXT);

  change({ modelLabel: NEXT, status: "done" });
  await expect.poll(chip).toBeNull();
  change({ modelLabel: NEXT });
  await expect.poll(chip).toBe(NEXT);

  inThread("[data-thread-collapse]")?.click();
  await expect.poll(() => document.querySelector("[data-record-thread-folded]")).not.toBeNull();
  expect(document.querySelector("[data-record-thread-folded] [data-model-chip]")).toBeNull();
});
