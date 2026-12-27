import { expect, it } from "vitest";
import { PASSED, passedRun, pullRequest, rehearsal } from "./helpers/batchPullFixtures";
import { runJobNames } from "./helpers/ciJobNames";

// FORK.md, "No Android checks": the fork builds and tests no Android, so a change
// to what the Android check reads must not put that check in front of its batch.
it("runs no Android check in a fork's batch whose changes reach Android", () => {
  const fork = "a-fork/infinitary";
  const names = runJobNames("batch-pull-request.yml", {
    ...passedRun,
    github: { ...pullRequest(rehearsal.branch, fork), repository: fork },
    needs: {
      ...passedRun.needs,
      "android-paths": { result: "success", outputs: { android: "true" } },
    },
  });
  expect(names.filter((name) => name.includes(" · Android "))).toEqual([]);
  expect(names.some((name) => name.includes(" · Desktop checks / "))).toBe(true);
  expect(names).toContain(PASSED);
});
