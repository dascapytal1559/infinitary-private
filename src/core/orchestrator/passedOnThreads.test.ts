/**
 * The line a first mate steer writes in its task's card threads when it
 * names the captain's messages (`writePassedOnLines`; docs/card-threads.md,
 * "A message passed on"), and the same messages in the thread beside the
 * task's record. The ask: see when a message to the first mate was relayed
 * to the crewmate, with roughly what it said. Each case drives `CrewSteer`'s
 * public door as the steer tool does and reads the two threads.
 */

import { describe, expect, it, vi } from "vitest";
import {
  endTurn,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
} from "../../../tests/helpers/crewHarness";
import { readTaskThread } from "../storage/conversationRead";
import { seedTask } from "../tasks/seedTask";

fakeCrewTimersEachTest();

const card = (id: string, title: string) => ({
  id,
  title,
  body: "<p>The pricing table has three plans. Show them as columns or as stacked rows?</p>",
  actions: [
    { id: "columns", label: "Columns", default: true },
    { id: "rows", label: "Stacked rows" },
  ] as never,
});

/** A started task whose crewmate put up two cards; `pass` steers it as the first mate's tool does. */
async function askedTask() {
  const crewmate = fakeCrewmate();
  const h = setup(crewmate);
  const { taskId } = await h.supervisor.intake.commission({
    title: "Lay out the pricing table",
    intent: intentOf("lay out the pricing table"),
  });
  await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
  await h.specs[0]?.onCard?.(card("layout", "Layout"));
  await h.specs[0]?.onCard?.(card("currency", "Currency"));
  const named = (title: string) => {
    const found = h.supervisor.cards.snapshot().find((entry) => entry.title === title);
    if (!found) throw new Error(`no card ${title}`);
    return found;
  };
  const ids = { layout: named("Layout").id, currency: named("Currency").id };
  const opened = new Set<string>();
  const pass = (asks: string[], gist?: string, cancel: string[] = []) => {
    for (const id of asks) {
      if (!opened.has(id)) h.tasks.capture.openAsk({ id, text: `message ${id}` });
      opened.add(id);
      h.tasks.capture.attachAsk(id, taskId, "tool:steer_crewmate", undefined, false, true);
    }
    return h.supervisor.steer.steerCrewmate(taskId, "Use columns on phones too.", "firstmate", {
      response: { mode: "guidance-only", ...(cancel.length ? { cancel } : {}) },
      asks,
      ...(gist ? { gist } : {}),
    });
  };
  const thread = (id: string) =>
    h.supervisor.cards.thread(id).messages.map((line) => `${line.who}: ${line.text}`);
  const besideRecord = () =>
    readTaskThread(h.db, { taskId }).lines.map(
      (line) => `${line.message.who}: ${line.message.text}`,
    );
  return { ...h, crewmate, taskId, named, ids, pass, thread, besideRecord };
}

describe("a message the first mate passes on to a crewmate", () => {
  it("writes its gist once in each of the task's open cards and beside the record", async () => {
    const h = await askedTask();
    await h.pass(["ask-1"], "“columns on phones too”");
    const line = "host: Your first mate passed on your message: “columns on phones too”";
    expect(h.thread(h.ids.layout)).toEqual([line]);
    expect(h.thread(h.ids.currency)).toEqual([line]);
    expect(h.besideRecord()).toEqual([line]);
    expect(h.supervisor.cards.thread(h.ids.layout).messages[0]?.said?.m).toBe(
      "cardThreadPassedOnGist",
    );

    // Said again to the same crewmate, it was already passed on.
    await h.pass(["ask-1"], "columns again");
    expect(h.thread(h.ids.layout)).toEqual([line]);
    expect(h.besideRecord()).toEqual([line]);
  });

  it("says without a gist only that it was passed on", async () => {
    const h = await askedTask();
    await h.pass(["ask-1"]);
    const line = "host: Your first mate passed on your message to this crewmate.";
    expect(h.thread(h.ids.layout)).toEqual([line]);
    expect(h.besideRecord()).toEqual([line]);
  });

  it("writes one counted line in a card for several messages, and one each beside the record", async () => {
    const h = await askedTask();
    await h.pass(["ask-1", "ask-2"], "columns, and US dollars");
    expect(h.thread(h.ids.layout)).toEqual([
      "host: Your first mate passed on 2 of your messages: columns, and US dollars",
    ]);
    const each = "host: Your first mate passed on your message: columns, and US dollars";
    expect(h.besideRecord()).toEqual([each, each]);
  });

  it("writes nothing for a refused steer, then its line once a steer is recorded", async () => {
    const h = await askedTask();
    seedTask(h.tasks, { id: "t-other", title: "Fix the nav", status: "idle" });
    const foreign = h.inbox.requestResponse("t-other", "Is the nav fixed?");
    await expect(h.pass(["ask-1"], "columns", [foreign.request.id])).rejects.toThrow(
      "Nothing was sent.",
    );
    expect(h.thread(h.ids.layout)).toEqual([]);
    expect(h.besideRecord()).toEqual([]);

    await h.pass(["ask-1"], "columns");
    expect(h.thread(h.ids.layout)).toHaveLength(1);
    expect(h.besideRecord()).toHaveLength(1);
  });

  it("writes nothing in an ended card", async () => {
    const h = await askedTask();
    await endTurn(h.crewmate, h.taskId, "Both questions are up.");
    h.supervisor.cards.resolve(h.named("Currency"), "columns", "columns");
    await h.pass(["ask-1"], "columns");
    expect(h.thread(h.ids.layout)).toHaveLength(1);
    expect(h.thread(h.ids.currency).filter((line) => line.includes("passed on"))).toEqual([]);
  });

  it("keeps secrets in a gist out of the line", async () => {
    const h = await askedTask();
    const key = `sk-ant-api03-${"a1B2c3D4".repeat(8)}`;
    await h.pass(["ask-1"], `use ${key}`);
    expect(h.thread(h.ids.layout)[0]).toContain("passed on your message: use ");
    expect(h.thread(h.ids.layout)[0]).not.toContain(key);
    expect(h.besideRecord()[0]).not.toContain(key);
  });
});
