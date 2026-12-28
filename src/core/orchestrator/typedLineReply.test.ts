import { TASK_THREAD_REPLY_ID } from "@shared/taskThread";
import { describe, expect, it } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { seedTask } from "../tasks/seedTask";

// The captain's ask for a chat window on a task's record: a line typed to a
// crewmate is answered beside the task, not under any card.
describe("a crewmate's answer to a line typed outside a card", () => {
  it("goes on the task's timeline, while an unknown card is still refused", () => {
    const { tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Build it", status: "running" });
    const cards = make();

    expect(
      cards.replyFromCrewmate("t1", {
        cardId: TASK_THREAD_REPLY_ID,
        text: "The build is halfway.",
      }),
    ).toBe("Replied in your task's thread.");
    expect(JSON.stringify(tasks.timeline("t1"))).toContain("The build is halfway.");

    expect(cards.replyFromCrewmate("t1", { cardId: "no-such-card", text: "Hello." })).toBe(
      `Unknown card "no-such-card". Read the card's id again; a reply names a card on the record.`,
    );
  });
});
