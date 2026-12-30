/**
 * A crewmate's turn that an app, client or tool error ends (INF-1325, the
 * approved plan of INF-1313: "An app, client or tool error that nobody
 * decided no longer closes a crewmate's task as failed"; docs/inbox.md, "An
 * app error"). Each case drives a real CrewSupervisor and its inbox
 * (tests/helpers/idleLadderHarness.ts) with the words such errors carried on
 * real tasks, and reads the record, the lane, the task's folder and the
 * first mate's wakes.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { atProviderWords, workPostureLabel } from "@shared/workPostureWords";
import { describe, expect, it } from "vitest";
import { endTurn, fakeCrewTimersEachTest, workComputer } from "../../../tests/helpers/crewHarness";
import { idleLadderHarness, minutes, settle } from "../../../tests/helpers/idleLadderHarness";
import type { ModelSession } from "../session/session";
import { ActivityStore } from "../storage/activityStore";
import { inboxBackoffMs } from "../storage/laneHolds";
import type { TaskRecord } from "../storage/taskRecords";
import { recentFeed } from "../tasks/taskFeed";
import { taskStopsCommand } from "../tasks/taskStops";

fakeCrewTimersEachTest();

const CLIENT_STOPPED = "Claude Code process exited with code 143";
const TOOL_FAILED = "Kept transcripts exceed 1 MB in this report.";
const GIT_FAILED = "Command failed: git reset --keep 76482e16";
const GUIDANCE = "check the hinge before the latch";

describe("a crewmate's turn an app error ends", () => {
  const { clock, stopped, sweepWhenDue } = idleLadderHarness();
  type Harness = Awaited<ReturnType<typeof stopped>>;

  /** The first mate's messages that name the failure, in order. */
  const told = (harness: Harness, words: string) => harness.ops.filter((op) => op.includes(words));

  const statusOf = (harness: Harness) =>
    workPostureLabel(
      harness.supervisor.postures.workPosture(harness.tasks.get(harness.taskId) as TaskRecord),
    );

  /** Steers the crewmate, whose turns then end on each error in turn. */
  async function failWith(harness: Harness, errors: readonly string[]) {
    await harness.supervisor.steer.steerCrewmate(harness.taskId, GUIDANCE);
    await settle();
    for (const [index, error] of errors.entries()) {
      if (index > 0) await sweepWhenDue(harness, harness.taskId);
      harness.crewmate.failPrompt(error);
      await settle();
    }
  }

  it.each([CLIENT_STOPPED, TOOL_FAILED, GIT_FAILED])(
    "keeps the task, its stops and its folders on %s, and sends its words again",
    async (error) => {
      const harness = await stopped();
      const { crewmate, taskId, tasks, inbox, paths, workspace } = harness;
      const folder = join(paths.crewmatesDir, taskId);
      const temp = join(folder, "temp");
      mkdirSync(temp, { recursive: true });
      const stops = taskStopsCommand(folder, () => clock.now);
      stops.add({ label: "the scratch database", command: "true" });
      stops.add({ label: "the preview server", command: "true" });

      const failedAt = clock.now;
      await failWith(harness, [error]);

      expect(tasks.get(taskId)?.status).toBe("active");
      expect(stops.list().stops?.map((stop) => stop.label)).toEqual([
        "the scratch database",
        "the preview server",
      ]);
      expect(workspace.retireTaskWorktree).not.toHaveBeenCalled();
      expect(inbox.allFor(taskId)).toMatchObject([
        { deliveredAt: null, failures: 1, nextAttemptAt: failedAt + inboxBackoffMs(1) },
      ]);

      const [wake, ...more] = told(harness, error);
      expect(more).toEqual([]);
      expect(wake).toContain("an error of the app, its client or a tool, not of its provider");
      expect(wake).not.toContain("at the provider");
      expect(wake).toContain(
        'Its registered stops have not run: "the scratch database", "the preview server".',
      );
      // No status lays it at the provider either.
      expect(statusOf(harness)).not.toBe(atProviderWords("retrying"));

      const prompts = crewmate.promptCalls.length;
      await sweepWhenDue(harness, taskId);
      expect(crewmate.promptCalls).toHaveLength(prompts + 1);
      expect(crewmate.promptCalls.at(-1)).toBe(GUIDANCE);
      await endTurn(crewmate, taskId, "Checked the hinge.");
      expect(inbox.allFor(taskId)).toEqual([]);
      expect(tasks.get(taskId)?.status).toBe("active");
    },
  );

  it("tells the first mate when the words go through after a second error, without naming the provider", async () => {
    const harness = await stopped();
    const { crewmate, taskId } = harness;
    await failWith(harness, [CLIENT_STOPPED, GIT_FAILED]);
    await sweepWhenDue(harness, taskId);
    await endTurn(crewmate, taskId, "Checked the hinge.");
    expect(told(harness, "is answering again")).toEqual([
      expect.stringContaining("after 2 failed tries; its guidance went through"),
    ]);
  });

  it("stops the retry at the third same error, though its numbers differ, and asks the first mate", async () => {
    const harness = await stopped();
    const { crewmate, taskId, tasks, inbox } = harness;
    // A client's last words carry its process number and when it stopped.
    await failWith(harness, [
      "Claude Code process exited with code 143 (pid 4127, 1798469171067)",
      "Claude Code process exited with code 143 (pid 4388, 1798469261067)",
      "Claude Code process exited with code 143 (pid 5012, 1798469441067)",
    ]);
    const prompts = crewmate.promptCalls.length;

    expect(inbox.holds.stuck(taskId)).toMatchObject({ refusals: 3 });
    const [wake, ...more] = told(harness, "3 times in a row");
    expect(more).toEqual([]);
    expect(wake).toContain("an error of the app, its client or a tool, not of its provider");
    expect(wake).not.toContain("stuck at its provider");
    expect(wake).toContain("It registered no stops.");
    expect(wake).toContain(
      `infinitary-task-axi update task ${tasks.get(taskId)?.key} unstick restart`,
    );
    expect(statusOf(harness)).not.toBe(atProviderWords("stuck"));
    const line = recentFeed(harness.tasks, new ActivityStore(harness.db), 200).find(({ text }) =>
      text.includes("3 tries in a row"),
    );
    expect(line?.text).toMatch(/^Problem: .+ - the app stopped retrying, and your first mate/);

    // No fourth try however long it waits; the task and its words stay.
    clock.now += minutes(60);
    harness.supervisor.watch.reconcileIdle(clock.now);
    await harness.supervisor.watch.sweepInbox(clock.now);
    await settle();
    expect(crewmate.promptCalls).toHaveLength(prompts);
    expect(inbox.allFor(taskId)).toHaveLength(1);
    expect(tasks.get(taskId)?.status).toBe("active");
  });

  it("counts only the same error in a row", async () => {
    const harness = await stopped();
    await failWith(harness, [CLIENT_STOPPED, CLIENT_STOPPED, GIT_FAILED, CLIENT_STOPPED]);
    expect(harness.inbox.holds.stuck(harness.taskId)).toBeUndefined();
    expect(told(harness, "times in a row since")).toEqual([]);
  });

  it("restarts from the third error on the first mate's answer, and says what ended the old conversation", async () => {
    const harness = await stopped();
    const { supervisor, crewmate, taskId, specs } = harness;
    await failWith(harness, [CLIENT_STOPPED, CLIENT_STOPPED, CLIENT_STOPPED]);
    const sessions = specs.length;
    expect(await supervisor.turns.unstick(taskId, "restart")).toMatchObject({ ok: true });
    await settle();
    expect(specs).toHaveLength(sessions + 1);
    const opening = crewmate.promptCalls.at(-1) ?? "";
    expect(opening).toContain(GUIDANCE);
    expect(opening).toContain("ended on the same error of the app, its client or a tool");
    expect(opening).not.toContain("the provider refused");
  });

  // The approved plan's step 4, as its review read it: an answer the third
  // error's wake offers is never described as for provider failures alone.
  it.each(["restart", "move"] as const)(
    "refuses unstick %s before the retry stops by pointing at the wake that offers it",
    async (how) => {
      const harness = await stopped();
      const { supervisor, taskId } = harness;
      await failWith(harness, [CLIENT_STOPPED]);
      const answer = await supervisor.turns.unstick(taskId, how);
      expect(answer.ok).toBe(false);
      expect(answer.text).toContain(`unstick ${how} takes a task whose wake offers it`);
    },
  );

  it("counts a client that stopped under its turn and said so as an event, as a thrown error is counted", async () => {
    const harness = await stopped();
    const { supervisor, crewmate, taskId, inbox } = harness;
    await supervisor.steer.steerCrewmate(taskId, GUIDANCE);
    await settle();
    for (let stop = 1; stop <= 3; stop++) {
      if (stop > 1) await sweepWhenDue(harness, taskId);
      const error = "Antigravity stopped: signal SIGTERM";
      crewmate.emit({ type: "turn_failed", taskId, error, clientFailed: true });
      crewmate.emit({ type: "turn_end", taskId });
      crewmate.finishPrompt();
      await settle();
    }
    expect(inbox.holds.stuck(taskId)).toMatchObject({ refusals: 3 });
    expect(told(harness, "at the provider")).toEqual([]);
  });

  it("keeps the provider's words and its retry for a thrown error that names the provider", async () => {
    const harness = await stopped();
    const OVERLOADED = 'API Error: 529 {"type":"error","error":{"type":"overloaded_error"}}';
    await failWith(harness, [OVERLOADED, OVERLOADED, OVERLOADED, OVERLOADED]);
    expect(harness.tasks.get(harness.taskId)?.status).toBe("active");
    expect(harness.inbox.holds.stuck(harness.taskId)).toBeUndefined();
    expect(told(harness, "failed at the provider")).toHaveLength(1);
  });

  // Its stops file is on the other computer, which tells their labels with
  // its conversation's state (`registered-stops.md`).
  it.each([
    {
      name: "as that computer told them",
      registeredStops: () => ["the test simulator"],
      words: 'Its registered stops have not run: "the test simulator".',
    },
    {
      name: "or names a computer too old to tell them",
      registeredStops: undefined,
      words: "Any stops it registered are on Studio laptop, which has not told their names",
    },
  ])("names the stops of a task on another computer, $name", async ({ registeredStops, words }) => {
    const LAPTOP = "studio-laptop";
    const harness = await stopped({
      machines: workComputer(LAPTOP, "Studio laptop", { folders: () => undefined }),
    });
    harness.tasks.placement.setDevice(harness.taskId, LAPTOP);
    if (registeredStops) {
      Object.assign(harness.crewmate, { registeredStops } satisfies Partial<ModelSession>);
    }
    await failWith(harness, [CLIENT_STOPPED]);
    expect(told(harness, CLIENT_STOPPED)[0]).toContain(words);
  });
});
