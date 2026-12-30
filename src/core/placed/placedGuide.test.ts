import { expect, it, vi } from "vitest";
import { placedWorldHooks, stops, world } from "../../../tests/helpers/placedWorld";
import {
  scriptedClaudeCleanup,
  scriptedClaudeWorld,
} from "../../../tests/helpers/scriptedClaudeContract";
import { CREW_GUIDE_TOOL_NAME } from "../prompts/crewGuides";

// Integration budget (docs/test-cohorts.md): real git on the computer and
// here and a restart across the real connection, as in placedPictures.test.ts.
vi.setConfig({ testTimeout: 10_000 });
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);
placedWorldHooks({ now: Date.now, reset: () => {} });

// The bug this guards: after the app on a computer that runs work restarted,
// as at every update, each open crewmate there was still told to run
// `infinitary-task-axi guide`, which answered "Unknown command".
it("keeps the guide command and the same conversation when the crewmate's computer restarts", async () => {
  const claude = await scriptedClaudeWorld();
  stops.push(scriptedClaudeCleanup);
  const at = await world(undefined, { claude });
  claude.answer({ text: "Reading the card rules." });
  await at.start("t-guide", "Plan the settings page.");
  const { tasks, supervisor } = at.home();
  await expect.poll(() => tasks.get("t-guide")?.activity).toBe("idle");
  const earlier = tasks.get("t-guide")?.sessionFile ?? "";
  expect(earlier).not.toBe("");
  const opened = at.openedSpecs.at(-1);
  expect(opened?.instructions).toContain("infinitary-task-axi guide");
  expect(opened?.tools).toContain(CREW_GUIDE_TOOL_NAME);
  const opens = at.openedSpecs.length;

  await at.restartComputer();
  await at.inReach("t-guide");
  claude.answer({ text: "Planned it." });
  await supervisor.steer.steerCrewmate("t-guide", "Keep it simple.", "captain");
  await expect.poll(() => tasks.get("t-guide")?.outcome).toBe("Planned it.");

  const reopened = at.openedSpecs.slice(opens);
  expect(reopened.length).toBeGreaterThan(0);
  for (const spec of reopened) {
    expect(spec.instructions).toBe(opened?.instructions);
    expect(spec.tools).toContain(CREW_GUIDE_TOOL_NAME);
  }
  expect(tasks.get("t-guide")?.sessionFile).toBe(earlier);
  expect(tasks.archive.sessions("t-guide")).toHaveLength(1);
});
