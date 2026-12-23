import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { belowTaskScore } from "../../../tests/helpers/belowTaskScore";
import { CLAMP_PROBE, probed, RISE, UTILITY_PRIORITY } from "../../../tests/helpers/markedQos";
import { TASK_OOM_SCORE_ADJ } from "../taskPrograms";
import { claudeClientSpawn } from "./claudeClientProcess";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/markedQos")).markedQos(importOriginal),
);

/** What a client started through the hook printed, once it exits. */
async function printed(
  owner: string | undefined,
  command: string,
  args: string[],
): Promise<string> {
  const spawnClient = claudeClientSpawn(owner === undefined ? {} : { owner });
  const child = spawnClient({
    command,
    args,
    cwd: "/tmp",
    env: process.env,
    signal: new AbortController().signal,
  });
  let out = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (data: string) => {
    out += data;
  });
  await new Promise((resolve) => child.stdout.once("end", resolve));
  return out.trim();
}

// #480: on Linux a coding Claude client, which runs a task's commands, is a task's program
// that the kernel's out-of-memory killer stops before the app; the first mate's own client
// has no task owner and keeps the app's score.
describe.runIf(process.platform === "linux")(
  "a Claude client's out-of-memory score on Linux",
  () => {
    beforeAll(belowTaskScore);

    it("starts a task's client at the task score, and the first mate's at the app's own", async () => {
      const score = ["/proc/self/oom_score_adj"];
      expect(await printed("task-1", "cat", score)).toBe(String(TASK_OOM_SCORE_ADJ));
      expect(await printed(undefined, "cat", score)).toBe(
        readFileSync("/proc/self/oom_score_adj", "utf8").trim(),
      );
    });
  },
);

// The captain on HOS-239: "move crew builds down to twenty", so the services they run sit
// above every crew client and everything it starts; the first mate's own client keeps the
// app's priority. A shell the client starts reads the clamp's mark and the priority it can
// rise to (`CLAMP_PROBE`, tests/helpers/markedQos.ts).
describe.runIf(process.platform === "darwin")("a Claude client's priority on a Mac", () => {
  it("starts a task's client, and every shell it starts, at utility, and the first mate's at the app's own", async () => {
    const runRisesTo = Number(execFileSync("/bin/sh", ["-c", RISE], { encoding: "utf8" }));
    const ran = async (owner: string | undefined) =>
      probed(await printed(owner, "/bin/sh", ["-c", CLAMP_PROBE]));
    const task = await ran("task-1");
    expect(task.clamp).toBe("utility");
    expect(task.risesTo).toBeLessThanOrEqual(UTILITY_PRIORITY);
    const firstMate = await ran(undefined);
    expect(firstMate.clamp).toBe("");
    expect(firstMate.risesTo > UTILITY_PRIORITY, `the run itself rises to ${runRisesTo}`).toBe(
      runRisesTo > UTILITY_PRIORITY,
    );
  });
});
