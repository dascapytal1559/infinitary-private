import { describe, expect, it, vi } from "vitest";
import {
  endTurn,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { openWorkHost, readOpenWork } from "./openWork";

fakeCrewTimersEachTest();

// The task's goal: "When a crewmate's revision of a card is saved but held until its turn
// ends, everyone can tell: ... the first mate's open-work read and the tasks read name the
// waiting version, and the crewmate's receipt says it is held instead of only Card shown."
describe("a crewmate's card revision held until its turn ends", () => {
  it("is named by the receipt, the first mate's open-work read and the tasks read until it shows", async () => {
    const crewmate = fakeCrewmate();
    const h = setup(crewmate, { crewmates: [] });
    const { taskId } = await h.supervisor.intake.commission({
      title: "Resize the meter's server",
      intent: intentOf("resize it"),
    });
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    const spec = h.specs[0]!;
    const emit = async (body: string) =>
      String(await spec.onCard!({ id: "restart", title: "Restart the reader", body, actions: [] }));

    expect(await emit("<p>Restarts on Tuesday.</p>")).not.toContain("held");
    await endTurn(crewmate, taskId, "The card is up.");
    const id = h.supervisor.cards.snapshot().find((card) => card.taskId === taskId)!.id;
    await h.supervisor.steer.steerCrewmate(taskId, "The day changed.", "firstmate");
    await tick();

    const receipt = await emit("<p>Restarts tonight.</p>");
    const waiting = h.supervisor.cards.get(id)!.offerId!;
    const openWork = async () =>
      (await readOpenWork(openWorkHost(h.tasks, h.supervisor), { card: id })).text;
    const taskRead = async () =>
      (await spec.onQueryTasks!({ key: h.tasks.get(taskId)!.key })).rows[0]!;

    expect(receipt).toContain("saved and held");
    const held = await openWork();
    expect(held).toContain(`"waiting_revision": "${waiting}:`);
    expect(held).toContain("Restarts on Tuesday.");
    expect((await taskRead()).card_waiting).toContain(`revision ${waiting}`);

    crewmate.finishPrompt();
    await tick();

    const shown = await openWork();
    expect(shown).toContain("Restarts tonight.");
    expect(shown).not.toContain("waiting_revision");
    expect((await taskRead()).card_waiting).toBeUndefined();
  });
});
