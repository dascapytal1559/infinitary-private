/**
 * The retention purge of a task whose crewmate is still opening its session
 * (docs/task-retention.md): the open stages the session's runbook skills in
 * the task's folder, and the purge removes that folder only once the open
 * has ended. Removed under the open, the purge failed with "directory not
 * empty" on a staged runbook folder, or left the open's files behind.
 * It drives a real CrewSupervisor through the crew harness
 * (tests/helpers/crewHarness.ts), with the bundled runbooks staged by the
 * code a Pi coding session opens with, in a scratch folder.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  bundledRunbooks,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
} from "../../../tests/helpers/crewHarness";
import { deferred } from "../../../tests/helpers/deferred";
import { stageRunbookSkills } from "../runbooks/runbooks";
import { claimStagingFolder } from "../session/stagingFolders";

fakeCrewTimersEachTest();

describe("the retention purge", () => {
  it("removes a task's folder only once its crewmate's session, still opening, has staged its skills", async () => {
    const crewmate = fakeCrewmate();
    const claimed = deferred<void>();
    const go = deferred<void>();
    const staged = deferred<string[]>();
    const { supervisor, paths } = setup(crewmate, {
      runbooks: bundledRunbooks(),
      open: async (spec) => {
        if (spec.shape.turns !== "rolling") throw new Error("A crewmate's session is rolling.");
        // As the Pi factory opens a coding session: a staging folder of its
        // own beside the record, then the runbook skills written into it.
        const staging = await claimStagingFolder(spec.shape.record.dir);
        claimed.resolve();
        await go.promise;
        const skills = await stageRunbookSkills(
          spec.runbookSkills ?? [],
          join(staging.dir, "runbook-skills"),
        );
        staged.resolve(skills.map((skill) => skill.name));
        void crewmate.closed().then(staging.release);
        return crewmate;
      },
    });
    const { taskId } = await supervisor.intake.commission({
      title: "Teach fractions",
      intent: intentOf("teach fractions over three days"),
    });
    await claimed.promise;

    const purging = supervisor.purgeAllTasks();
    // The purge has let the crewmate go; its open goes on writing.
    await vi.waitFor(() => expect(supervisor.sessions.conversationBusy(taskId)).toBe(false));
    go.resolve();

    await expect(purging).resolves.toMatchObject({ purged: 1 });
    expect(await staged.promise).toContain("lessons");
    expect(existsSync(join(paths.crewmatesDir, taskId))).toBe(false);
  });
});
