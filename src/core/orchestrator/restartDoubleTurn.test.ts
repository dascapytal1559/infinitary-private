/**
 * Two turns started in one conversation (docs/inbox.md, "A turn asked over another"). The bug: at an
 * app start, a stopped job's end, its sweep and the idle nudge all waited for one conversation to
 * open, and the refusal of the second turn closed two running tasks as failed.
 */
import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  reboot,
} from "../../../tests/helpers/crewHarness";
import { idleLadderHarness, minutes, settle } from "../../../tests/helpers/idleLadderHarness";
import { type ModelSession, StillWorkingError } from "../session/session";
import { InboxStore } from "../storage/inboxStore";
import { TaskService } from "../tasks/taskService";

fakeCrewTimersEachTest();

/** A session that refuses a prompt over a running one, as `ClaudeRollingSession.prompt` does. */
function strictCrewmate() {
  const crewmate = fakeCrewmate();
  const { prompt } = crewmate;
  crewmate.prompt = (...args) =>
    crewmate.isStreaming() ? Promise.reject(new StillWorkingError()) : prompt(...args);
  return crewmate;
}

describe("a start that opens one conversation for two turns", () => {
  const { clock, hostClock, clockedSetup } = idleLadderHarness();

  /** A task the app quit on while it waited, with a Claude background job when named, and the next launch's crew over its record: its conversation opens once the case says so. */
  async function restarted(job?: { id: string; description: string }) {
    const crewmate = fakeCrewmate();
    const { supervisor, db, paths, workspace, cardStore } = clockedSetup(crewmate);
    const { taskId } = await supervisor.intake.commission({
      title: "Long race",
      intent: intentOf("Start"),
    });
    await settle();
    crewmate.finishPrompt();
    await settle();
    if (job) {
      crewmate.emit({ type: "background_work_changed", count: 1, tasks: [job] });
      const goes = crewmate.dispose.getMockImplementation();
      crewmate.dispose.mockImplementation(() => {
        const ended = {
          status: "stopped",
          by: "close",
          output: { path: "/tmp/x.output" },
        } as const;
        crewmate.emit({
          type: "background_work_changed",
          count: 0,
          tasks: [{ ...job, ended }],
        });
        goes?.();
      });
    }
    clock.now += minutes(200);
    await supervisor.disposeAll();

    const boot = strictCrewmate();
    let opened!: (session: ModelSession) => void;
    const opening = new Promise<ModelSession>((resolve) => {
      opened = resolve;
    });
    const inbox = new InboxStore(db, { now: hostClock });
    const record = new TaskService({ db, strict: true, now: hostClock });
    const fresh = reboot(
      { paths, db, workspace, tasks: record },
      vi.fn(() => opening),
      { now: hostClock, cardStore, inbox },
    );
    inbox.holds.resetInFlight();
    const open = async (swept: Promise<void>) => {
      expect(boot.promptCalls).toEqual([]);
      opened(boot);
      await swept;
      for (let turn = 0; turn < 10; turn++) await settle();
    };
    return { fresh, record, boot, taskId, open };
  }

  for (const nudged of [true, false])
    it(`keeps a task with a stopped background job open (${nudged ? "nudge while the conversation opens" : "control: no nudge"})`, async () => {
      const { fresh, record, boot, taskId, open } = await restarted({
        id: "bybac1mss",
        description: "Record the race",
      });
      // `recoverAtBoot`'s own order: job ends, the inbox sweep, then the idle sweep.
      const deliver = fresh.watch.holdJobDeliveries();
      await fresh.jobEnds.recoverInTurns(settle);
      deliver();
      const swept = fresh.watch.sweepInbox(clock.now);
      await settle();
      if (nudged) await fresh.watch.reconcileIdleInTurns(hostClock, settle);
      await settle();
      await open(swept);

      expect(record.get(taskId)).toMatchObject({ status: "active", closedReason: null });
      // The nudge's turn ends, and the job's end is the next turn's words: nothing was lost.
      if (nudged) {
        expect(boot.promptCalls).toHaveLength(1);
        boot.finishPrompt();
        for (let turn = 0; turn < 10; turn++) await settle();
      }
      expect(boot.promptCalls.at(-1)).toContain("bybac1mss did not finish");
    });

  // Outside issue #2738: nine waiting tasks closed at once after an update, with no job named.
  // The sweep follows the first message in the same moment, before the opening conversation is on record.
  it("keeps a task open when two messages reach it while its conversation opens", async () => {
    const { fresh, record, boot, taskId, open } = await restarted();
    const first = fresh.steer.steerCrewmate(taskId, "The captain replied on your card: go on");
    const swept = fresh.watch.sweepInbox(clock.now);
    await settle();
    const second = fresh.steer.steerCrewmate(taskId, "Finish the last lap");
    await settle();
    await open(swept);
    await Promise.all([first, second]);

    expect(record.get(taskId)).toMatchObject({ status: "active", closedReason: null });
    expect(boot.promptCalls).toHaveLength(1);
    boot.finishPrompt();
    for (let turn = 0; turn < 10; turn++) await settle();
    const said = boot.promptCalls.join("\n");
    expect(said.split("The captain replied on your card: go on")).toHaveLength(2);
    expect(said.split("Finish the last lap")).toHaveLength(2);
  });
});

describe("a turn asked while another runs", () => {
  const { clock, clockedSetup, stopped } = idleLadderHarness();

  it("leaves the running turn's record alone and serves its words next", async () => {
    const crewmate = strictCrewmate();
    const { supervisor, tasks, inbox } = clockedSetup(crewmate);
    const { taskId } = await supervisor.intake.commission({
      title: "Long race",
      intent: intentOf("Start"),
    });
    await settle();
    const running = await supervisor.sessions.resumeTask(taskId, "lane-resume");
    crewmate.emit({ type: "assistant_delta", taskId, text: "Lap 40 of 50 is recorded." });
    const id = inbox.enqueue(taskId, "Record the pit stops too");
    inbox.markDelivered([id]);

    await supervisor.turns.runTurn(running, "Record the pit stops too", [id]);

    expect(crewmate.promptCalls).toHaveLength(1);
    expect(tasks.get(taskId)).toMatchObject({ status: "active", activity: "running" });
    expect(inbox.get(id)).toMatchObject({ attempts: 0, deliveredAt: null });
    crewmate.emit({ type: "turn_end", taskId });
    crewmate.finishPrompt();
    await settle();
    expect(tasks.get(taskId)?.outcomeSummary).toContain("Lap 40 of 50 is recorded.");
    expect(crewmate.promptCalls).toHaveLength(2);
    expect(crewmate.promptCalls[1]).toContain("Record the pit stops too");
  });

  it("keeps the task open when only its session knows of the running turn, and asks again at the next sweep", async () => {
    const crewmate = fakeCrewmate();
    const { supervisor, tasks, inbox, taskId } = await stopped({}, crewmate);
    const { prompt } = crewmate;
    let asked = 0;
    crewmate.prompt = () => {
      asked += 1;
      // Asked again without end, the sixth waits, so the case fails on its count and never hangs.
      return asked > 5 ? new Promise(() => {}) : Promise.reject(new StillWorkingError());
    };

    await supervisor.steer.steerCrewmate(taskId, "Record the pit stops too");
    for (let turn = 0; turn < 10; turn++) await settle();

    expect(tasks.get(taskId)).toMatchObject({ status: "active", closedReason: null });
    expect(asked).toBe(1);
    expect(inbox.allFor(taskId)).toMatchObject([{ attempts: 0, deliveredAt: null }]);
    crewmate.prompt = prompt;
    await supervisor.watch.sweepInbox(clock.now);
    await settle();
    expect(crewmate.promptCalls.at(-1)).toContain("Record the pit stops too");
  });
});
