import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  reportTurn,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { seedProject } from "../workspace/seedProject";
import type { CrewmateSpec } from "./crewSession";

fakeCrewTimersEachTest();

const HEAD = "0123456789abcdef0123456789abcdef01234567";

/**
 * A reviewer that put `questions` to the captain, one card each, and declared
 * its wait: idle, or still in the turn that asked them.
 */
async function waitingReview(questions: readonly string[], stillWriting = false) {
  const builder = fakeCrewmate();
  const reviewer = fakeCrewmate();
  const { supervisor, tasks, db, specs, workspace } = setup(builder, {
    routedModel: { provider: "openai-codex", id: "gpt-5.5" },
    crewmates: [reviewer],
  });
  seedProject(db, {
    id: "home-lab",
    name: "home-lab",
    path: scratchDir("infinitary-home-lab-"),
    origin: "https://github.com/meter-co/home-lab.git",
    delivery: "direct-pr",
  });
  const { taskId: builderId } = await supervisor.intake.commission({
    title: "Archive the old message folder",
    intent: intentOf("Free the disk space the old folder takes"),
    repoId: "home-lab",
    shape: { rigor_ask: "reviewed" },
  });
  await tick();
  await reportTurn(builder, builderId, "The clean-up script is committed.");
  vi.mocked(workspace.branchHead).mockResolvedValue(HEAD);
  const { taskId: reviewId } = await supervisor.intake.commission({
    title: "Review",
    intent: intentOf("Free the disk space the old folder takes"),
    shape: { review_of: builderId },
  });
  await tick();
  const cardId = (title: string) => {
    const card = supervisor.cards.snapshot().find((entry) => entry.title === title);
    if (!card) throw new Error(`no card "${title}" is up`);
    return card.id;
  };
  const putUp = async (titles: readonly string[]) => {
    for (const title of titles)
      (specs[1] as CrewmateSpec).onCard?.({
        id: title.toLowerCase().replaceAll(" ", "-"),
        title,
        body: "<p>One reader still opens the old database.</p>",
        actions: [
          { id: "keep", label: "Keep it", default: true },
          { id: "move", label: "Move it" },
        ],
      });
    await specs[1]?.onReport?.("The question is on its card.", undefined, {
      wait: { reason: "Choose what happens to the old database", cardId: cardId(titles[0] ?? "") },
    });
  };
  const endTurn = () => reportTurn(reviewer, reviewId, "The question is on its card.");
  const ask = async (titles: readonly string[]) => {
    await putUp(titles);
    await endTurn();
  };
  await putUp(questions);
  if (!stillWriting) await endTurn();
  return {
    ask,
    endTurn,
    cardId,
    answer: async (title: string) => {
      supervisor.cardActions.act(cardId(title), "keep");
      await tick();
    },
    /** The reviewer's next turn, which a message to it starts. */
    nextTurn: async () => {
      const turns = reviewer.promptCalls.length;
      await supervisor.steer.steerCrewmate(reviewId, "Read the builder's new version.");
      await vi.waitFor(() => expect(reviewer.promptCalls).toHaveLength(turns + 1));
    },
    waitsOn: () => ({
      wait: tasks.get(reviewId)?.delivery?.captainWait?.cardId,
      gate: tasks.get(reviewId)?.gate?.ref,
    }),
    waiting: () => {
      const record = tasks.get(reviewId);
      return Boolean(record?.delivery?.captainWait) || record?.gate?.kind === "captain";
    },
  };
}

// The bug this fixes: a review whose only question the captain had answered
// still said "Waiting for your decision". The choice goes to its builder and
// starts no turn of the reviewer's, which is what ends a declared wait.
describe("a reviewer's declared wait once the captain answers", () => {
  it("ends with the answer to its only question", async () => {
    const env = await waitingReview(["Keep the old database"]);
    const id = env.cardId("Keep the old database");
    expect(env.waitsOn()).toEqual({ wait: id, gate: id });
    await env.answer("Keep the old database");
    expect(env.waiting()).toBe(false);
  });

  it("stands while another of its questions is open, and ends with the last answer", async () => {
    const env = await waitingReview(["Keep the old database", "Remove the old apps"]);
    const named = env.cardId("Keep the old database");
    const other = env.cardId("Remove the old apps");
    await env.answer("Keep the old database");
    expect(env.waitsOn()).toEqual({ wait: named, gate: other });
    await env.answer("Remove the old apps");
    expect(env.waiting()).toBe(false);
  });

  it("never starts when the answer came before the turn that asked ended", async () => {
    const env = await waitingReview(["Keep the old database"], true);
    await env.answer("Keep the old database");
    await env.endTurn();
    expect(env.waiting()).toBe(false);
  });

  it("starts at that turn's end while another of its questions is open", async () => {
    const env = await waitingReview(["Keep the old database", "Remove the old apps"], true);
    const named = env.cardId("Keep the old database");
    const other = env.cardId("Remove the old apps");
    await env.answer("Keep the old database");
    await env.endTurn();
    expect(env.waitsOn()).toEqual({ wait: named, gate: other });
    await env.answer("Remove the old apps");
    expect(env.waiting()).toBe(false);
  });

  it("starts again when the reviewer asks again after the answer", async () => {
    const env = await waitingReview(["Keep the old database"]);
    await env.answer("Keep the old database");
    await env.nextTurn();
    await env.ask(["Keep the log files too"]);
    const id = env.cardId("Keep the log files too");
    expect(env.waitsOn()).toEqual({ wait: id, gate: id });
  });
});
