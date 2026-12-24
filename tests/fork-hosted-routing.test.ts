import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { offHosted } from "../fork/hosted-routing";

// INF-832's approved goal: the fork turns on verify.yml and source-journeys.yml only if every job of a
// Linux-only request resolves to ubuntu-24.04 or macos-15, with no label its own Macs' runner-up serves.
// installer_only and installer_reuse (mac-installer.yml's jobs, on a Mac of its own) are never part of that request.
const SWEEP = ["verify", "source-journeys", "linux-startup"].map((name) => ({
  name,
  text: readFileSync(`.github/workflows/${name}.yml`, "utf8"),
}));

// The fork repository's variables as the forge read them on 24 Dec: only the phone pools.
const FORK_VARIABLES = {
  MAC_QUEUES:
    '{"phone":"fork-phone","phone_small":"fork-phone-small","release_phone":"fork-phone"}',
};

const offByFile = (variables: Record<string, string>) =>
  Object.fromEntries(SWEEP.map(({ name, text }) => [name, offHosted(text, variables)]));

describe("the sweep's workflows on the fork's repository", () => {
  it("keeps every job on GitHub's own Linux or macOS machines", () => {
    expect(offByFile(FORK_VARIABLES)).toEqual({
      verify: [],
      "source-journeys": [],
      "linux-startup": [],
    });
  });

  it("names the job when a repository variable would send it to another machine", () => {
    expect(offByFile({ ...FORK_VARIABLES, LINUX_RUNNER: "fork-linux" })["source-journeys"]).toEqual(
      [{ job: "source-desktop", labels: ["fork-linux"] }],
    );
    const split = { MAC_QUEUES: '{"phone":"fork-phone","split":"fork-phone"}' };
    expect(offByFile(split).verify).toEqual([{ job: "lane", labels: ["fork-phone"] }]);
  });
});
