import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  reportTurn,
  setup,
  tick,
  typedReview,
} from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { seedProject } from "../workspace/seedProject";
import type { CrewmateSpec } from "./crewSession";

fakeCrewTimersEachTest();

/**
 * Intent: INF-273. On Dec 17 a reviewer returned one auto-fix warning and
 * asked the first mate for two other things in the same report; the builder
 * heard nothing and sat idle for 53 minutes, while the crew list went on
 * saying its review was open. Its finding and its ask are the fixture here.
 * INF-1597: the captain then chose upstream's hold for a pass beside an ask,
 * "after the first mate answers, so nothing ships with a question open".
 */
const HEAD = "53719fc0a4be7c1d90a2f0123456789abcdef012";
const ASK = "File the two archive gaps this review found outside the change";
const FIX = {
  id: "f8-godel-path-doc",
  severity: "warning" as const,
  file: "docs/godel.md",
  line: 41,
  text: "the page names the old export path",
  action: "auto-fix" as const,
};
const QUESTION = {
  id: "f9-retention",
  severity: "warning" as const,
  file: "src/export.ts",
  line: 12,
  text: "exports are kept for ever",
  action: "ask-user" as const,
};

/** A builder whose committed change its reviewer is reading. */
async function underReview() {
  const builder = fakeCrewmate();
  const reviewer = fakeCrewmate();
  const { supervisor, tasks, db, ops, workspace, specs } = setup(builder, {
    crewmates: [reviewer],
  });
  seedProject(db, {
    id: "wolf",
    name: "wolf",
    path: scratchDir("infinitary-wolf-"),
    origin: "https://github.com/meter-co/wolf.git",
    delivery: "local-only",
  });
  const { taskId: builderId } = await supervisor.intake.commission({
    title: "Export the Godel tables",
    intent: intentOf("export the tables"),
    repoId: "wolf",
    shape: { rigor_ask: "reviewed" },
  });
  await tick();
  await reportTurn(builder, builderId, "Committed the export.");
  vi.mocked(workspace.branchHead).mockResolvedValue(HEAD);
  const { taskId: reviewId } = await supervisor.intake.commission({
    title: "Review",
    intent: intentOf("export the tables"),
    shape: { review_of: builderId },
  });
  await tick();
  const before = ops.length;
  const heard = (crew: typeof builder) =>
    [...crew.promptCalls, ...vi.mocked(crew.steer).mock.calls.map(([text]) => text)].join("\n");
  return {
    tasks,
    reviewId,
    reviewKey: tasks.get(reviewId)?.key,
    builderHeard: () => heard(builder),
    reviewerHeard: () => heard(reviewer),
    woken: () => ops.slice(before),
    crewLine: () => supervisor.facts.crewStatus(builderId)[0]?.review,
    files: (title: string) =>
      specs[1]?.onFollowup?.({
        title,
        goal: "One archive is kept for each export.",
        why: "A second archive overwrites the first.",
        priority: "high",
      }),
    async returns(input: Parameters<typeof typedReview>[2]) {
      await (specs[1] as CrewmateSpec).onReport?.("Read the whole change.", undefined, {
        validation: typedReview(tasks, reviewId, input),
        needsFirstmate: ASK,
      });
      await reportTurn(reviewer, reviewId, "Read the whole change.");
    },
  };
}

describe("a reviewer's verdict in a report that also asks the first mate (INF-273)", () => {
  it("sends the builder its fixes and wakes the first mate once, with the ask", async () => {
    const w = await underReview();
    expect(w.crewLine()).toBe(`review open (${w.reviewKey})`);
    await w.returns({ code: "findings", findings: [FIX] });
    expect(w.builderHeard()).toContain(
      "f8-godel-path-doc warning docs/godel.md:41 the page names the old export path - auto-fix",
    );
    expect(w.woken()).toEqual([expect.stringContaining(ASK)]);
    expect(w.crewLine()).toBe(`review open (${w.reviewKey}); last returned findings at 53719fc`);
  });

  it("sends the reviewer its question for the captain and wakes the first mate once, with the ask", async () => {
    const w = await underReview();
    await w.returns({ code: "findings", findings: [QUESTION] });
    expect(w.reviewerHeard()).toContain(
      "Findings for the captain:\n- f9-retention warning src/export.ts:12 exports are kept for ever - ask-user",
    );
    expect(w.builderHeard()).not.toContain("f9-retention");
    expect(w.woken()).toEqual([expect.stringContaining(ASK)]);
  });

  it("keeps a pass from its builder with the review open, and tells the first mate it waits", async () => {
    const w = await underReview();
    await w.returns({ code: "clear" });
    expect(w.builderHeard()).not.toContain("The review passed");
    expect(w.tasks.get(w.reviewId)?.status).toBe("active");
    expect(w.woken()).toEqual([
      expect.stringMatching(
        `${ASK}.*Its review passed at 53719fc, and the host has not told the builder`,
      ),
    ]);
    expect(w.crewLine()).toBe("review passed at 53719fc");
  });

  it("wakes the first mate with a blocked verdict beside the ask, and lists a filing once", async () => {
    const w = await underReview();
    w.files("Refuse a second archive of one export");
    await w.returns({ code: "blocked" });
    expect(w.woken()).toEqual([
      expect.stringContaining(ASK),
      expect.stringContaining("with verdict blocked"),
    ]);
    expect(w.woken().join("\n").split("Refuse a second archive of one export")).toHaveLength(2);
    expect(w.crewLine()).toBe(`review open (${w.reviewKey}); last returned blocked at 53719fc`);
  });
});
