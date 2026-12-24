import { afterEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { seedTask } from "../tasks/seedTask";

/**
 * The captain's words: a chip "if card was drawn by a different model to task", "before 'Revised
 * 8:08pm'". So a shown card carries the model that wrote its version and when that version was
 * written, whether or not a newer one waits behind it.
 */
describe("a card's writer and written time", () => {
  afterEach(() => vi.useRealTimers());

  it("follows the version shown, not the first one saved or the newest", () => {
    // The card store dates a replaced version by the system clock.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1000);
    const { tasks, make } = setup(undefined, () => Date.now());
    seedTask(tasks, { id: "t1", title: "Retry failed uploads", status: "idle" });
    const cards = make();
    const meta = "Retry failed uploads";
    const first = { title: "Retry failed uploads", body: "<p>Ready to build.</p>", actions: [] };
    const opus = { model: "Claude Opus 5.6", modelId: "anthropic/claude-opus-5-6" };
    const sonnet = { model: "Claude Sonnet 5.6", modelId: "anthropic/claude-sonnet-5-6" };
    const id = cards.emitCrewmateCard("t1", first, meta, opus);
    cards.closeOut({ kind: "crewmate", taskId: "t1" }, "report");

    vi.setSystemTime(2000);
    const body = "<p>Ready to build, with a retry limit.</p>";
    cards.emitCrewmateCard("t1", { ...first, id, body }, meta, sonnet);
    cards.closeOut({ kind: "crewmate", taskId: "t1" }, "report");
    // The stage keeps the version the captain has in front of them.
    expect(cards.snapshot()[0]).toMatchObject({ ...opus, body: first.body, writtenAt: 1000 });

    // A restart brings the newer version to the stage, with its own writer and time.
    const revised = { ...sonnet, body, writtenAt: 2000, createdAt: 1000 };
    expect(make().snapshot()[0]).toMatchObject(revised);
  });
});
