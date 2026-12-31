import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// INF-1604's answer, the captain's pick "Pre-sync phone-daily.yml + 3:30 AM backstop + queue fix":
// a whole iPhone run starts each of its waiting jobs before any small branch check.

interface Waiting {
  job: string;
  pool: string;
  queued: string;
}

const setup = JSON.parse(readFileSync(resolve("fork/phone-lines.json"), "utf8")) as {
  order: string[];
};

// The line for zm4-1 on 30 December 2026 as run 52786450744's job 4 ended, from GitHub's job
// records. The small checks went first that night, and the run waited 65 minutes for them.
const NOW = "2026-12-30T17:15:16Z";
const SMALL: Waiting[] = [
  { job: "small 52796222777", pool: "fork-phone-small", queued: "2026-12-30T16:57:11Z" },
  { job: "small 52796234117", pool: "fork-phone-small", queued: "2026-12-30T16:58:07Z" },
];
const whole = (queued: string): Waiting[] =>
  ["whole job 1", "whole job 2", "whole job 3"].map((job) => ({ job, pool: "fork-phone", queued }));

/** runner-up's order rules at the commit FORK.md pins (internal/plan/rules.go, `before`). A rule
 *  this does not know throws, since runner-up is Go and no test here can run its planner. */
function ranked(line: Waiting[], now: string): string[] {
  const minutes = (job: Waiting) => (Date.parse(now) - Date.parse(job.queued)) / 60_000;
  const compare = (x: Waiting, y: Waiting) => {
    for (const rule of setup.order) {
      const [kind, value = ""] = rule.split(":");
      if (kind === "shortest") continue; // The recorded line holds no learned runtimes, so all tie.
      const wait = kind === "waited" ? /^(\d+)m$/.exec(value)?.[1] : undefined;
      if (kind !== "pool" && !wait) throw new Error(`unknown order rule ${rule}`);
      const first = (job: Waiting) =>
        wait ? minutes(job) >= Number(wait) : value.split(",").includes(job.pool);
      if (first(x) !== first(y)) return first(x) ? -1 : 1;
      if (wait && first(x)) break;
    }
    return Date.parse(x.queued) - Date.parse(y.queued);
  };
  return [...line].sort(compare).map(({ job }) => job);
}

describe("the phone lines' order", () => {
  const WHOLE_FIRST = [
    "whole job 1",
    "whole job 2",
    "whole job 3",
    "small 52796222777",
    "small 52796234117",
  ];

  it("starts a whole run's waiting jobs before the small checks asked for after it", () => {
    expect(ranked([...SMALL, ...whole("2026-12-30T16:05:07Z")], NOW)).toEqual(WHOLE_FIRST);
  });

  it("starts them before small checks that already waited over an hour for ZM4", () => {
    const later = "2026-12-30T18:05:07Z";
    expect(ranked([...SMALL, ...whole(later)], later)).toEqual(WHOLE_FIRST);
  });
});
