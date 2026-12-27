import { onStage } from "@shared/cards";
import { describe, expect, it, vi } from "vitest";
import {
  endTurn,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";

fakeCrewTimersEachTest();

// INF-1108, from a crewmate's card on another computer: the captain replied
// under it, the crewmate revised it and kept working, and the window still drew
// the old plan and its old yes. The goal of INF-1110: a press there chooses
// nothing and brings the newer version up.

const OLD = "<p>Restarts from Tue 29 Dec. One reader up to US$15.</p>";
const NEW = "<p>Restarts from tonight. Second reader, up to US$20 in all.</p>";
const YES = "yes-and-sent";
const REFUSAL = "This action changed or still waits for other work.";

async function raised() {
  const crewmate = fakeCrewmate();
  const h = setup(crewmate, { crewmates: [] });
  const { taskId } = await h.supervisor.intake.commission({
    title: "AWS resize",
    intent: intentOf("resize"),
  });
  await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
  const spec = h.specs[0];
  const emit = (body: string, covers: string, more: object = {}) =>
    spec?.onCard?.({
      id: "ireland2-restart",
      title: "ireland2 restart: your yes",
      body,
      actions: [
        { id: YES, label: "Yes, and I sent the message", default: true },
        { id: "not-now", label: "Not now" },
      ],
      allows: { action: YES, covers },
      ...more,
    } as never);
  emit(OLD, "Restarts from Tue 29 Dec, one reader up to US$15");
  await endTurn(crewmate, taskId, "Card is up.");
  const id = h.supervisor.cards.snapshot()[0]?.id ?? "";
  const drawn = () => h.supervisor.cards.snapshot().find((card) => card.id === id);
  const press = () => {
    const card = drawn();
    h.supervisor.cardActions.act(id, YES, "chrome", undefined, {
      offerId: card?.offerId,
      lifecycleId: card?.lifecycleId,
      id: "press-0001",
    });
  };
  const kept = () => h.tasks.get(taskId)?.delivery?.captainAllowances;
  return { h, crewmate, taskId, id, emit, drawn, press, kept };
}

const revised = "Restarts from tonight, second reader up to US$20";

describe("a press on a card whose newer version is saved but not shown", () => {
  it.each([
    ["the captain replied and the crewmate answered", "answered"],
    ["the captain replied and the crewmate only noted progress", "interim"],
    ["no reply waits", "unprompted"],
  ] as const)("chooses nothing and shows the newer one when %s", async (_name, how) => {
    const f = await raised();
    if (how === "unprompted") {
      await f.h.supervisor.steer.steerCrewmate(f.taskId, "Correct the card.", "firstmate");
      await tick();
      f.emit(NEW, revised);
    } else {
      f.h.supervisor.cardActions.replyToCard(f.id, "i think fixed engine asap");
      await tick();
      const asked = f.h.supervisor.cards.thread(f.id).messages.at(-1)?.id;
      f.emit(NEW, revised, {
        reply: "I changed the plan's times and your yes.",
        ...(how === "answered" ? { answersMessage: asked } : { interim: true }),
      });
    }
    await tick();
    expect(f.drawn()?.body).toContain(OLD);

    expect(f.press).toThrow(REFUSAL);
    await tick();

    const card = f.drawn();
    expect(card?.body).toContain(NEW);
    expect(card && onStage(card)).toBe(true);
    expect(f.kept()).toBeUndefined();

    // Read again, the same press is the captain's yes to the new words.
    f.press();
    await tick();
    expect(f.drawn()).toBeUndefined();
    expect(f.kept()).toEqual([expect.objectContaining({ covers: revised })]);
  });

  it("leaves a note whose newer words wait unread when Got it is pressed", async () => {
    const f = await raised();
    const note = (body: string) =>
      f.h.specs[0]?.onCard?.({ id: "step", title: "Step", body, actions: [] } as never);
    await f.h.supervisor.steer.steerCrewmate(f.taskId, "Post a step note.", "firstmate");
    note("<p>Step 1 of 2.</p>");
    await endTurn(f.crewmate, f.taskId, "Noted.");
    await f.h.supervisor.steer.steerCrewmate(f.taskId, "Next step.", "firstmate");
    await tick();
    note("<p>Step 2 of 2.</p>");
    await tick();
    const step = f.h.supervisor.cards.snapshot().find((card) => card.title === "Step")?.id ?? "";
    const body = () => f.h.supervisor.cards.snapshot().find((card) => card.id === step)?.body;
    expect(body()).toBe("<p>Step 1 of 2.</p>");

    expect(() => f.h.supervisor.pressNote(step)).toThrow(REFUSAL);

    expect(body()).toBe("<p>Step 2 of 2.</p>");
  });
});
