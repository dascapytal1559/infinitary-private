import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nearLimitLines } from "../scripts/near-limit";
import {
  phoneExecutionArguments,
  phoneLimitUses,
  phoneTestAllowances,
} from "../scripts/phone-test-plan";

describe("the native test's outer deadline", () => {
  // INF-5387's plan, piece 1: an ordinary test's allowance is its part's deadline, in whole seconds.
  it("gives ordinary tests their part's deadline, leaves graded allowances to Xcode, and collects no diagnostics", () => {
    const allowances = phoneTestAllowances("settings-pages", 960_611);
    expect(phoneExecutionArguments(false, allowances)).toEqual([
      "-test-timeouts-enabled",
      "YES",
      "-collect-test-diagnostics",
      "never",
      "-default-test-execution-time-allowance",
      "961",
      "-maximum-test-execution-time-allowance",
      "961",
    ]);
    expect(phoneExecutionArguments(true, allowances)).toEqual([
      "-test-timeouts-enabled",
      "YES",
      "-collect-test-diagnostics",
      "never",
    ]);
  });
  // The ask: one stuck test must not use up the job's time and hide the tests after it. In run 52982110207 the rest
  // part, whose recorded time was 672 seconds, lost every test after its 207th, which waited out the gate's 30 minutes.
  it("ends a stuck test of the rest part in three minutes, and lets its journeys run as long as the part", () => {
    const args = phoneExecutionArguments(false, phoneTestAllowances("rest", 2 * 672_000));
    expect(args[args.indexOf("-default-test-execution-time-allowance") + 1]).toBe("180");
    expect(args[args.indexOf("-maximum-test-execution-time-allowance") + 1]).toBe("1344");
  });
});

// INF-19681, the captain: "slow tests get fixed early", his pick "Build it at 85%". Each line is a passed case of a real
// branch request, and each allowance twice the part's recorded time then.
describe("a phone part near its time limit", () => {
  const drafts = "-[InfinitaryUITests.PhoneJourney testDraftsAcrossHomes]";
  const ran = (test: string, seconds: string) =>
    [
      `Test Case '${test}' started.`,
      `Test Case '${test}' passed (${seconds} seconds).`,
      "Test Suite 'PhoneJourney' passed at 2026-12-25 12:00:00.000.",
    ].join("\n");

  it("is named past 85% of the whole minutes XCTest allows its test", () => {
    // XCTest stopped this part's test at 420 seconds, not 371.
    expect(
      nearLimitLines(
        phoneLimitUses(
          "talk-drafts",
          ran(drafts, "405.465"),
          phoneTestAllowances("talk-drafts", 371_126),
        ),
      ),
    ).toEqual([
      "The slowest passing run of these tests used more than 85% of its time limit:",
      "- talk-drafts, InfinitaryUITests.PhoneJourney testDraftsAcrossHomes: 405.5 s of 420.0 s (96.5%)",
      "Split the test or make it do less work. A test docs/test-cohorts.md covers takes the limit that page’s rule gives.",
    ]);
  });

  it("keeps its room when it is near only the allowance before that rounding", () => {
    const merge = "-[InfinitaryUITests.PhoneJourney testMergeCard]";
    expect(
      nearLimitLines(
        phoneLimitUses(
          "cards-merge",
          ran(merge, "313.643"),
          phoneTestAllowances("cards-merge", 362_238),
        ),
      ),
    ).toEqual([]);
  });

  it("reads no failed case, whose part already fails", () => {
    const failed = readFileSync(
      "tests/fixtures/phone-test-plan/cards-swipe-failed-xcodebuild.log",
      "utf8",
    );
    expect(
      phoneLimitUses("cards-swipe", failed, phoneTestAllowances("cards-swipe", 180_000)),
    ).toEqual([]);
  });

  // Both readings are the rest part's in phone runs 52950685129 and 52982110207.
  it("reads the rest part's journeys against the part and its other tests against their own limit", () => {
    const output = [
      ran("-[InfinitaryUITests.PhoneJourney testCharacterAndPastChoices]", "252.243"),
      ran(
        "-[InfinitaryTests.PhoneHomeStillTests testAnArrivalDrawsTheShownCardOnlyWhenItChangesIt]",
        "41.613",
      ),
    ].join("\n");
    expect(
      phoneLimitUses("rest", output, phoneTestAllowances("rest", 2 * 672_000)).map(
        ({ limitMs }) => limitMs,
      ),
    ).toEqual([23 * 60_000, 3 * 60_000]);
  });
});
