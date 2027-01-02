/**
 * A conversation that never took a turn, reopened (INF-1682): an update's renewal, a move and a
 * reopen each open a new conversation and queue why on the task's lane, and a Claude client
 * writes no transcript before its first prompt. A reopen before that turn, as a hand-over or its
 * computer's restart makes, opens another id with nothing lost, and the restart still waiting
 * says why, naming the earlier transcript where the task's folders are now. Each case drives a
 * real CrewSupervisor through the crew harness (tests/helpers/crewHarness.ts).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  type FakeCrewmate,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { crewmateSessionsDir } from "../paths";
import { seedTask } from "../tasks/seedTask";
import { conversationRestartWake } from "./turnWakes";

fakeCrewTimersEachTest();

const RESTARTED = "Your conversation has restarted";
const RIVETS = "Goal: count the rivets.";
/** A Claude task whose record names `sessionFile`, with its brief and its sessions folder. */
function claudeTask(crewmate: FakeCrewmate, id: string, sessionFile: string) {
  const harness = setup(crewmate, {
    alsoServes: ["claude"],
    bind: async (accountId) => ({ backend: "claude", accountId: accountId ?? "" }),
  });
  seedTask(harness.tasks, {
    id,
    title: "Held task",
    prompt: "old work",
    repoId: null,
    repoDir: "/tmp/repo",
    worktreeDir: "/tmp/wt",
    branch: `fm/task-${id}`,
    sessionFile,
    accountId: "acct_signed_in",
    status: "idle",
    createdAt: Date.now(),
  });
  harness.tasks.recordBrief(id, [RIVETS]);
  const dir = crewmateSessionsDir(harness.paths, id);
  mkdirSync(dir, { recursive: true });
  /** Queues a restart as an earlier open did, naming where it saved the earlier transcript then. */
  const queue = (
    restart: Parameters<typeof conversationRestartWake>[0]["restart"],
    earlier?: string,
  ) =>
    harness.inbox.enqueueWake(
      id,
      conversationRestartWake({
        restart,
        taskKey: harness.tasks.get(id)?.key ?? "",
        brief: RIVETS,
        ...(earlier ? { earlier } : {}),
      }),
      "agent",
      id,
    );
  return { ...harness, dir, queue };
}

it("tells a conversation that never took a turn its waiting restart once, naming its transcript's folder now", async () => {
  const crewmate = fakeCrewmate({
    sessionId: "c-new",
    resume: { backend: "claude", sessionId: "c-new" },
  });
  const { supervisor, tasks, dir, queue } = claudeTask(crewmate, "t-empty", "c-empty");
  // An update renewed c-used into c-empty; a hand-over then carried c-used's folder here.
  queue({ from: "c-used", changed: ["prompt"] }, "/work/tasks/t-empty/sessions/c-used.jsonl");
  writeFileSync(join(dir, "c-used.jsonl"), '{"type":"user"}\n');

  await supervisor.steer.steerCrewmate("t-empty", "carry on");
  await tick();

  const prompt = crewmate.promptCalls[0] ?? "";
  expect(prompt.split(RESTARTED)).toHaveLength(2);
  expect(prompt.split(RIVETS)).toHaveLength(2);
  expect(prompt).toContain(join(dir, "c-used.jsonl"));
  expect(prompt).not.toContain("/work/tasks/");
  expect(prompt).toMatch(/carry on$/);
  expect(
    tasks
      .timeline("t-empty")
      .filter((event) => event.kind === "note")
      .map((event) => event.text),
  ).not.toContain("its earlier conversation could not be reopened, so it starts a fresh one");
  expect(tasks.get("t-empty")?.sessionFile).toBe("c-new");
  expect(tasks.archive.sessions("t-empty").at(-1)).toMatchObject({
    conversation: "c-new",
    began: "unopenable",
    current: true,
  });
});

it("serves the oldest of the restarts stacked on a conversation that never took a turn, and handles them all", async () => {
  const crewmate = fakeCrewmate({
    sessionId: "c-empty",
    resume: { backend: "claude", sessionId: "c-empty" },
  });
  const { supervisor, inbox, dir, queue } = claudeTask(crewmate, "t-stack", "c-empty");
  // A Pi conversation renewed into c-lost, saved where the work service kept its folders, then
  // each reopen of a conversation that had taken no turn queued another restart.
  const pi = "/work/tasks/t-stack/sessions/2026-12-29T16-00-00-000Z_0b5c.jsonl";
  queue({ from: pi, changed: ["prompt"] }, pi);
  queue({ from: "c-lost", changed: "unopenable" });
  queue({ from: "c-empty", changed: "unopenable" });
  writeFileSync(join(dir, "2026-12-29T16-00-00-000Z_0b5c.jsonl"), '{"type":"user"}\n');

  await supervisor.steer.steerCrewmate("t-stack", "carry on");
  await tick();
  const prompt = crewmate.promptCalls[0] ?? "";
  expect(prompt.split(RESTARTED)).toHaveLength(2);
  expect(prompt.split(RIVETS)).toHaveLength(2);
  expect(prompt).toContain(join(dir, "2026-12-29T16-00-00-000Z_0b5c.jsonl"));
  expect(prompt).not.toContain("/work/tasks/");

  crewmate.emit({ type: "turn_end", taskId: "t-stack" });
  crewmate.finishPrompt();
  await tick();
  expect([...inbox.allFor("t-stack"), ...inbox.inFlight("t-stack")]).toEqual([]);
});
