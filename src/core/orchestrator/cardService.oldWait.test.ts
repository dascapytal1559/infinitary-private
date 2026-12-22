import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { seedTask } from "../tasks/seedTask";

const decision = {
  title: "Which way?",
  body: "<p>Two ways to go.</p>",
  actions: [
    { id: "left", label: "Left" },
    { id: "right", label: "Right", default: true },
  ],
};

describe("a card an older build held for other work", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // The captain asked to take the wait for other work out and keep the list as
  // upstream draws it; a card held by it then comes back as an ordinary card
  // (docs/saved-data-compatibility.md, "A card's old wait for work").
  it("returns to the stage at the next start", () => {
    const { db, tasks, make } = setup();
    seedTask(tasks, { id: "t1", title: "Build it", status: "idle" });
    seedTask(tasks, { id: "t2", title: "Fix the other thing", status: "running" });
    const before = make();
    const asked = before.emitCrewmateCard("t1", decision, "m");
    before.closeOut({ kind: "crewmate", taskId: "t1" }, "report");
    const question = before.addMessage(asked, "captain", "Wait for the other fix first?");
    before.replyFromCrewmate("t1", {
      cardId: asked,
      text: "Yes, this waits for t2.",
      answersMessage: question.id,
    });
    before.dispose();
    // The older build saved its wait as a close-out with this column beside it,
    // and its own reader kept such a card off the stack.
    db.prepare("UPDATE cards SET awaiting = 'close-out', waits_for_json = ? WHERE id = ?").run(
      JSON.stringify({
        on: [{ kind: "task", id: "t2", label: "t2" }],
        since: Date.now(),
        message: question.id,
      }),
      asked,
    );

    const after = make();
    const returned = after.snapshot().find((card) => card.id === asked);
    expect(returned).toMatchObject({ id: asked, status: "ready" });
    expect(returned?.awaiting).toBeUndefined();
    expect(
      tasks
        .timeline("t1")
        .filter((event) => event.kind === "card_raised" && event.ref === asked)
        .map((event) => event.data),
    ).toContainEqual(expect.objectContaining({ closeOut: "restart" }));
  });
});
