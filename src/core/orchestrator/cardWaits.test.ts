import type { Card } from "@shared/cards";
import { describe, expect, it, vi } from "vitest";
import { setup } from "../../../tests/helpers/cardServiceHarness";
import { setup as crewSetup, fakeCrewmate, reboot } from "../../../tests/helpers/crewHarness";
import type { InboxRow } from "../storage/inboxStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { cardMutationText } from "./cardMutationText";
import type { CardService } from "./cardService";

/**
 * A card that waits for work (docs/card-threads.md, "A card that waits for
 * work"). The captain's words: "after I have respond with my concerns to the
 * card is it's no longer under my decision. It's now kind of waiting for the
 * workers, waiting for other cards to be ready." The fixture is the day they
 * asked: a question on SCR-630 answered with a concern, HOS-124 doing the
 * work that answers it, and two more cards that concern also holds.
 */

const CONCERN = "I don't want to pick a host before we know what it costs to move";
const ANSWER = "Agreed. I'm pricing the move first, then I'll ask again with the numbers.";
const CHOICES = [
  { id: "keep", label: "Keep the host", default: true },
  { id: "move", label: "Move", default: false },
];

type Wake = { card: string; on: string[] };

function fixture() {
  const clock = { t: 1_000 };
  const f = setup(undefined, () => clock.t);
  const later = () => {
    clock.t += 1_000;
  };
  const wakes: Wake[] = [];
  const rows = new Map<string, InboxRow>();
  const lane = { busy: false, held: false, takes: true };
  /** The cards the app was asked to choose on by itself (the Decision cards setting). */
  const offeredToTheApp: string[] = [];
  const start = (): CardService =>
    f.make(undefined, undefined, {
      chooseAutomatically: (card) => {
        offeredToTheApp.push(card.id);
        return false;
      },
      waitAuthor: {
        wake: (card, wake) => {
          if (!lane.takes) return false;
          const { facts } = wake;
          if (facts.kind !== "card-wait-over") throw new Error(`unexpected wake ${facts.kind}`);
          wakes.push({ card: card.id, on: facts.on.map((entry) => entry.label) });
          rows.set(card.id, {
            attempts: 0,
            failures: 0,
            cuts: 0,
            stuckAt: null,
            escalatedAt: null,
            deliveredAt: null,
          } as InboxRow);
          return true;
        },
        wakeRow: (card) => rows.get(card.id),
        busy: () => lane.busy,
        held: () => lane.held,
      },
    });
  const service = { now: start() };
  for (const [id, title] of [
    ["scr", "Choose a host for the scraper"],
    ["hos", "Price the move"],
    ["lia", "Pick the plan for the index"],
  ])
    seedTask(f.tasks, { id: id as string, title: title as string, status: "running" });
  const key = (id: string) => f.tasks.get(id)?.key as string;

  const firstmateCard = (title: string, actions: Card["actions"] = CHOICES): string => {
    const id = service.now.addFirstmateCard({
      title,
      body: `<p>${title}</p>`,
      actions,
      asking: true,
    });
    service.now.closeOut({ kind: "firstmate" }, "idle");
    later();
    return id;
  };
  const crewmateCard = (taskId: string, title = "Which host?", actions = CHOICES): string => {
    const id = service.now.emitCrewmateCard(
      taskId,
      { title, body: `<p>${title}</p>`, actions, asking: true },
      title,
      "model",
    );
    service.now.closeOut({ kind: "crewmate", taskId }, "idle");
    later();
    return id;
  };
  const captainSays = (id: string, text = CONCERN): number => {
    const { id: message } = service.now.addMessage(id, "captain", text);
    later();
    return message;
  };
  const firstmateReplies = (
    cardId: string,
    waitsOn: string[] | undefined,
    answersMessage: number,
    extra: { interim?: boolean } = {},
  ): string =>
    cardMutationText(
      service.now.replyAs(
        { actor: "firstmate" },
        { cardId, text: ANSWER, answersMessage, ...(waitsOn ? { waitsOn } : {}), ...extra },
      ),
    );
  const crewmateReplies = (
    taskId: string,
    cardId: string,
    waitsOn: string[] | undefined,
    answersMessage: number,
  ): string =>
    service.now.replyFromCrewmate(taskId, {
      cardId,
      text: ANSWER,
      answersMessage,
      ...(waitsOn ? { waitsOn } : {}),
    });
  /** The card as every window hears it. */
  const drawn = (id: string): Card | undefined => {
    service.now.flushBroadcast();
    return f.pushes.at(-1)?.find((card) => card.id === id);
  };
  const ends = async (id: string, status: "done" | "dropped" = "done"): Promise<void> => {
    f.tasks.close(id, {
      status,
      reason: status === "done" ? "finished" : "superseded",
      actor: "firstmate",
    });
    await Promise.resolve();
    later();
  };
  /** The author's lane hands the wake to a turn, which then ends. */
  const authorTurn = (cardId: string, author: Parameters<CardService["closeOut"]>[0]): void => {
    const row = rows.get(cardId);
    if (row) rows.set(cardId, { ...row, deliveredAt: clock.t });
    service.now.closeOut(author, "idle");
    rows.delete(cardId);
    later();
  };
  return {
    ...f,
    key,
    later,
    wakes,
    rows,
    lane,
    offeredToTheApp,
    get cards() {
      return service.now;
    },
    restart: () => {
      service.now.dispose();
      service.now = start();
    },
    firstmateCard,
    crewmateCard,
    captainSays,
    firstmateReplies,
    crewmateReplies,
    drawn,
    ends,
    authorTurn,
  };
}

const onStack = (card: Card | undefined) => card !== undefined && card.awaiting === undefined;

describe("a card that waits for the work its author's answer names", () => {
  it("leaves the stack on a first mate's answer, and returns after the work closes and its author's turn ends", async () => {
    const f = fixture();
    const id = f.firstmateCard("Which host?");
    expect(onStack(f.drawn(id))).toBe(true);
    const asked = f.captainSays(id);
    const answered = f.firstmateReplies(id, [f.key("hos")], asked);
    expect(answered).toContain(f.key("hos"));
    f.cards.closeOut({ kind: "firstmate" }, "idle");

    expect(f.drawn(id)).toMatchObject({
      awaiting: "work",
      waitsFor: { on: [{ kind: "task", id: "hos", label: f.key("hos") }], message: asked },
    });
    expect(f.drawn(id)?.actions.map((action) => action.label)).toEqual(
      expect.arrayContaining(["Keep the host", "Move"]),
    );

    await f.ends("hos");
    expect(f.wakes).toEqual([{ card: id, on: [f.key("hos")] }]);
    expect(f.drawn(id)?.awaiting).toBe("work");
    f.authorTurn(id, { kind: "firstmate" });
    expect(onStack(f.drawn(id))).toBe(true);
    expect(f.drawn(id)?.waitsFor).toBeUndefined();
  });

  it("does the same on a crewmate's answer, and when the work is dropped rather than finished", async () => {
    const f = fixture();
    const id = f.crewmateCard("scr");
    const asked = f.captainSays(id);
    expect(f.crewmateReplies("scr", id, [f.key("hos")], asked)).toContain(f.key("hos"));
    f.cards.closeOut({ kind: "crewmate", taskId: "scr" }, "idle");
    expect(f.drawn(id)?.awaiting).toBe("work");

    await f.ends("hos", "dropped");
    expect(f.wakes).toEqual([{ card: id, on: [f.key("hos")] }]);
    f.authorTurn(id, { kind: "crewmate", taskId: "scr" });
    expect(onStack(f.drawn(id))).toBe(true);
  });

  it("returns at the author's own turn when the answer names nothing, as before", () => {
    const f = fixture();
    const own = f.firstmateCard("Which host?");
    f.firstmateReplies(own, undefined, f.captainSays(own));
    f.cards.closeOut({ kind: "firstmate" }, "idle");
    expect(onStack(f.drawn(own))).toBe(true);

    const crew = f.crewmateCard("scr");
    f.crewmateReplies("scr", crew, undefined, f.captainSays(crew));
    f.cards.closeOut({ kind: "crewmate", taskId: "scr" }, "idle");
    expect(onStack(f.drawn(crew))).toBe(true);
  });

  it("waits for another card by its task's key, until the captain answers that one", async () => {
    const f = fixture();
    const other = f.crewmateCard("lia", "Which plan?");
    const id = f.firstmateCard("Which host?");
    f.firstmateReplies(id, [other], f.captainSays(id));
    f.cards.closeOut({ kind: "firstmate" }, "idle");
    expect(f.drawn(id)?.waitsFor?.on).toEqual([{ kind: "card", id: other, label: f.key("lia") }]);
    expect(onStack(f.drawn(other))).toBe(true);

    f.cards.resolve(f.cards.get(other) as Card, "chose", "keep");
    await Promise.resolve();
    expect(f.wakes).toEqual([{ card: id, on: [f.key("lia")] }]);
    f.authorTurn(id, { kind: "firstmate" });
    expect(onStack(f.drawn(id))).toBe(true);
  });

  it("waits for everything named, dropping each as it ends", async () => {
    const f = fixture();
    const id = f.firstmateCard("Which host?");
    f.firstmateReplies(id, [f.key("hos"), f.key("lia")], f.captainSays(id));
    await f.ends("lia");
    expect(f.wakes).toEqual([]);
    expect(f.drawn(id)?.waitsFor?.on.map((entry) => entry.label)).toEqual([f.key("hos")]);
    await f.ends("hos");
    expect(f.wakes).toHaveLength(1);
  });

  it("holds the first mate's other open cards on one reply of the captain's, and returns all three", async () => {
    const f = fixture();
    const cards = ["Which host?", "Which plan?", "Which index?"].map((title) =>
      f.firstmateCard(title),
    );
    const asked = f.captainSays(cards[0] as string);
    for (const id of cards) f.firstmateReplies(id, [f.key("hos")], asked);
    f.cards.closeOut({ kind: "firstmate" }, "idle");
    expect(cards.map((id) => f.drawn(id)?.waitsFor?.on[0]?.label)).toEqual(
      cards.map(() => f.key("hos")),
    );
    await f.ends("hos");
    for (const id of cards) {
      f.authorTurn(id, { kind: "firstmate" });
    }
    expect(cards.map((id) => onStack(f.drawn(id)))).toEqual([true, true, true]);
  });

  // docs/fleet.md, "Decision cards": the app chooses only on a card's first arrival, so one that comes back is the
  // captain's to answer, though the words it waited on are under another card.
  it("comes back for the captain to answer, never for the app to choose on", async () => {
    const f = fixture();
    const asked = f.captainSays(f.firstmateCard("Which host?"));
    const marked = f.crewmateCard("scr");
    expect(f.offeredToTheApp).toEqual([marked]);
    f.firstmateReplies(marked, [f.key("hos")], asked);
    f.cards.closeOut({ kind: "firstmate" }, "idle");
    await f.ends("hos");
    f.authorTurn(marked, { kind: "crewmate", taskId: "scr" });
    expect(onStack(f.drawn(marked))).toBe(true);
    expect(f.offeredToTheApp).toEqual([marked]);
  });

  it("links no task to the work, so nothing holds an early choice", () => {
    const f = fixture();
    const id = f.crewmateCard("scr");
    f.crewmateReplies("scr", id, [f.key("hos")], f.captainSays(id));
    expect(f.tasks.graph.waitingOn("scr")).toEqual([]);
    const card = f.cards.get(id) as Card;
    f.cards.resolve(card, "chose", "move");
    expect(f.drawn(id)).toBeUndefined();
    expect(f.cardStore.past(id)?.ending).toMatchObject({ how: "chose", actionId: "move" });
  });

  it("ends the wait for the captain's next reply, whose answer says again whether it waits", () => {
    const f = fixture();
    const id = f.firstmateCard("Which host?");
    f.firstmateReplies(id, [f.key("hos")], f.captainSays(id));
    f.cards.closeOut({ kind: "firstmate" }, "idle");
    const again = f.captainSays(id, "how long will pricing it take?");
    expect(f.cards.get(id)).toMatchObject({ awaiting: "answer" });
    expect(f.cards.get(id)?.waitsFor).toBeUndefined();
    f.firstmateReplies(id, [f.key("hos")], again);
    expect(f.cards.get(id)).toMatchObject({ awaiting: "work", waitsFor: { message: again } });
  });

  it("returns a card waiting for its own task at that task's next report, not at the turn that answered", () => {
    const f = fixture();
    const id = f.crewmateCard("scr");
    f.crewmateReplies("scr", id, [f.key("scr")], f.captainSays(id));
    f.cards.waits.reported("scr", false);
    f.cards.closeOut({ kind: "crewmate", taskId: "scr" }, "idle");
    expect(f.drawn(id)?.awaiting).toBe("work");

    f.cards.waits.reported("scr", true);
    f.cards.closeOut({ kind: "crewmate", taskId: "scr" }, "idle");
    expect(onStack(f.drawn(id))).toBe(true);
  });

  it("follows a task another one took over", async () => {
    const f = fixture();
    const id = f.firstmateCard("Which host?");
    f.firstmateReplies(id, [f.key("hos")], f.captainSays(id));
    f.tasks.graph.link("hos", "lia", "replaced-by", "firstmate");
    await f.ends("hos", "dropped");
    expect(f.wakes).toEqual([]);
    expect(f.drawn(id)?.waitsFor?.on).toEqual([{ kind: "task", id: "lia", label: f.key("lia") }]);
  });
});

// INF-393's spec, case 2: a crewmate card's task sits under Working while its
// card waits, so its supervision reads the wait and never nudges it as idle.
describe("the task of a crewmate's card that waits for work", () => {
  const held = (f: ReturnType<typeof fixture>, taskId = "scr") => ({
    witness: f.cards.holdWitness(taskId),
    awaits: f.cards.holdAwaits(taskId).map((task) => task.id),
    posture: f.cards.holdPosture(taskId),
  });
  const FREE = { witness: undefined, awaits: [], posture: undefined };
  const HELD = { witness: "wait", awaits: ["hos"], posture: { kind: "close" } };

  it("rests until the work ends, as waiting on another task", async () => {
    const f = fixture();
    const id = f.crewmateCard("scr");
    expect(held(f)).toEqual(FREE);
    f.crewmateReplies("scr", id, [f.key("hos")], f.captainSays(id));
    f.cards.closeOut({ kind: "crewmate", taskId: "scr" }, "idle");
    expect(held(f)).toEqual(HELD);
    expect(held(f, "hos")).toEqual(FREE);

    await f.ends("hos");
    expect(held(f)).toEqual(FREE);
  });

  it("holds nothing for its own next report, or for a first mate's card", () => {
    const f = fixture();
    const own = f.crewmateCard("scr");
    f.crewmateReplies("scr", own, [f.key("scr")], f.captainSays(own));
    expect(f.cards.get(own)?.waitsFor?.on).toMatchObject([{ id: "scr", own: true }]);
    expect(held(f)).toEqual(FREE);

    const mate = f.firstmateCard("Which host?");
    f.firstmateReplies(mate, [f.key("hos")], f.captainSays(mate));
    expect(f.cards.get(mate)?.awaiting).toBe("work");
    expect(held(f)).toEqual(FREE);
  });
});

describe("a wait whose author's turn never comes", () => {
  const waiting = () => {
    const f = fixture();
    const id = f.firstmateCard("Which host?");
    f.firstmateReplies(id, [f.key("hos")], f.captainSays(id));
    f.cards.closeOut({ kind: "firstmate" }, "idle");
    return { f, id };
  };

  it("keeps waiting through a restart while the work is open", () => {
    const { f, id } = waiting();
    f.restart();
    expect(f.drawn(id)).toMatchObject({
      awaiting: "work",
      waitsFor: { on: [{ label: f.key("hos") }] },
    });
  });

  it("returns at the restart when the work ended, before it or while the app was closed", async () => {
    const before = waiting();
    await before.f.ends("hos");
    before.f.restart();
    expect(onStack(before.f.drawn(before.id))).toBe(true);

    const closed = waiting();
    closed.f.cards.dispose();
    await closed.f.ends("hos");
    closed.f.restart();
    expect(onStack(closed.f.drawn(closed.id))).toBe(true);
    expect(closed.f.wakes).toEqual([]);
  });

  // INF-396's live run: the start returned the card through parts of the crew's supervisor not made yet, and the app
  // opened no window. The stand-in host above has them all, so this one starts the real supervisor again.
  it("lets the app start when the work ended while it was closed, and returns the card and its task's gate", async () => {
    const { db, paths, workspace, tasks, supervisor } = crewSetup(fakeCrewmate());
    await Promise.resolve();
    for (const [id, title] of [
      ["scr", "Choose a host for the scraper"],
      ["hos", "Price the move"],
    ] as const)
      seedTask(tasks, { id, title, status: "idle", worktreeDir: `/work/${id}` });
    const id = supervisor.cards.emitCrewmateCard(
      "scr",
      { title: "Which host?", body: "<p>Which host?</p>", actions: CHOICES, asking: true },
      "Which host?",
      "model",
    );
    supervisor.cards.closeOut({ kind: "crewmate", taskId: "scr" }, "idle");
    const { id: asked } = supervisor.cards.addMessage(id, "captain", CONCERN);
    supervisor.cards.replyFromCrewmate("scr", {
      cardId: id,
      text: ANSWER,
      answersMessage: asked,
      waitsOn: [tasks.get("hos")?.key as string],
    });
    supervisor.cards.closeOut({ kind: "crewmate", taskId: "scr" }, "idle");
    expect(supervisor.cards.get(id)?.awaiting).toBe("work");
    expect(tasks.get("scr")?.gate).toBeNull();
    supervisor.disposeAll();

    const reopened = new TaskService({ db, strict: true });
    reopened.close("hos", { status: "done", reason: "finished", actor: "firstmate" });
    const restarted = reboot(
      { paths, db, workspace },
      vi.fn(async () => fakeCrewmate()),
      { tasks: reopened },
    );
    expect(onStack(restarted.cards.get(id))).toBe(true);
    await restarted.watch.sweepGates(Date.now());
    expect(reopened.get("scr")?.gate).toMatchObject({ kind: "captain", ref: id });
    restarted.disposeAll();
  });

  it("returns at once when no turn can be asked for", async () => {
    const { f, id } = waiting();
    f.lane.takes = false;
    await f.ends("hos");
    expect(onStack(f.drawn(id))).toBe(true);
  });

  it("returns at the next pass when the turn failed, was lost or its lane is held, and not while it is coming", async () => {
    const coming = waiting();
    await coming.f.ends("hos");
    coming.f.cards.recheckHeld();
    expect(coming.f.drawn(coming.id)?.awaiting).toBe("work");

    const failed = waiting();
    await failed.f.ends("hos");
    failed.f.rows.set(failed.id, {
      ...(failed.f.rows.get(failed.id) as InboxRow),
      attempts: 1,
    });
    failed.f.cards.recheckHeld();
    expect(onStack(failed.f.drawn(failed.id))).toBe(true);

    const gone = waiting();
    await gone.f.ends("hos");
    gone.f.rows.delete(gone.id);
    gone.f.cards.recheckHeld();
    expect(onStack(gone.f.drawn(gone.id))).toBe(true);

    const held = waiting();
    await held.f.ends("hos");
    held.f.lane.held = true;
    held.f.cards.recheckHeld();
    expect(onStack(held.f.drawn(held.id))).toBe(true);
  });

  it("does not return early at the end of a turn that had not heard the work ended", async () => {
    const { f, id } = waiting();
    await f.ends("hos");
    f.cards.closeOut({ kind: "firstmate" }, "idle");
    expect(f.drawn(id)?.awaiting).toBe("work");
  });
});

describe("what a card may not wait for", () => {
  /** A refused line writes nothing and leaves the card where it was. */
  const refused = (
    f: ReturnType<typeof fixture>,
    id: string,
    reply: () => string,
    says: RegExp,
  ): void => {
    const before = f.cards.thread(id).messages.length;
    expect(reply()).toMatch(says);
    expect(f.cards.thread(id).messages).toHaveLength(before);
    expect(f.cards.get(id)?.waitsFor).toBeUndefined();
  };

  it("refuses an unknown task, a closed one and an empty list, each saying what passes", async () => {
    const f = fixture();
    const id = f.firstmateCard("Which host?");
    const asked = f.captainSays(id);
    refused(
      f,
      id,
      () => f.firstmateReplies(id, ["HOS-999"], asked),
      /Name an open task by its key/,
    );
    refused(f, id, () => f.firstmateReplies(id, [" "], asked), /at least one open task key/);
    await f.ends("hos");
    refused(
      f,
      id,
      () => f.firstmateReplies(id, [f.key("hos")], asked),
      /is closed[\s\S]*write the line without waits_on/,
    );
  });

  it("refuses two cards waiting on each other, straight or through the work between them", () => {
    const f = fixture();
    const first = f.crewmateCard("scr");
    const second = f.crewmateCard("lia", "Which plan?");
    f.crewmateReplies("scr", first, [second], f.captainSays(first));
    const asked = f.captainSays(second);
    const circle = /already waits for this card[\s\S]*Name the work that must finish first/;
    refused(f, second, () => f.crewmateReplies("lia", second, [first], asked), circle);
    refused(f, second, () => f.crewmateReplies("lia", second, [f.key("scr")], asked), circle);
  });

  it("refuses the app's own card and a merge card", () => {
    const f = fixture();
    const merge = f.crewmateCard("scr", "Merge the host change?", [
      { id: "merge", label: "Merge", default: true, effect: { kind: "merge", after: "close" } },
    ] as unknown as typeof CHOICES);
    const onMerge = f.captainSays(merge);
    refused(
      f,
      merge,
      () => f.crewmateReplies("scr", merge, [f.key("hos")], onMerge),
      /a merge card never waits[\s\S]*without waits_on/,
    );
    const host: Card = {
      id: "host-note",
      title: "Your sign-in expired",
      body: "<p>Sign in again.</p>",
      actions: CHOICES,
      status: "ready",
      createdAt: 1,
      author: "host",
      priority: 2,
      meta: "host",
    };
    f.cards.put(host);
    const onHost = f.captainSays(host.id);
    refused(
      f,
      host.id,
      () => f.firstmateReplies(host.id, [f.key("hos")], onHost),
      /the app's own cards leave by themselves/,
    );
  });

  // The review of INF-396 found a revision judged by the version it replaced.
  it("judges an answer sent with a revision by the card it revises into", () => {
    const f = fixture();
    const MERGE = [
      { id: "merge", label: "Merge", default: true, effect: { kind: "merge", after: "close" } },
    ] as unknown as typeof CHOICES;
    const revises = (id: string, actions: typeof CHOICES, answersMessage: number) =>
      f.cards.emitCrewmateCard(
        "scr",
        {
          id,
          title: "Which host?",
          body: "<p>Which host?</p>",
          actions,
          reply: ANSWER,
          answersMessage,
          waitsOn: [f.key("hos")],
        },
        "Which host?",
        "model",
      );

    const plain = f.crewmateCard("scr");
    const asked = f.captainSays(plain);
    expect(() => revises(plain, MERGE, asked)).toThrow(/a merge card never waits/);
    expect(f.cards.get(plain)?.actions.map((action) => action.id)).toEqual(
      expect.arrayContaining(["keep", "move"]),
    );
    expect(f.cards.get(plain)?.waitsFor).toBeUndefined();

    const merge = f.crewmateCard("scr", "Merge the host change?", MERGE);
    revises(merge, CHOICES, f.captainSays(merge));
    f.cards.closeOut({ kind: "crewmate", taskId: "scr" }, "idle");
    expect(f.drawn(merge)).toMatchObject({
      awaiting: "work",
      waitsFor: { on: [{ kind: "task", id: "hos" }] },
    });
  });

  it("refuses a line that answers nothing: an interim one, one naming no message, and one already answered", () => {
    const f = fixture();
    const id = f.firstmateCard("Which host?");
    const asked = f.captainSays(id);
    refused(
      f,
      id,
      () => f.firstmateReplies(id, [f.key("hos")], asked, { interim: true }),
      /Drop interim/,
    );
    refused(
      f,
      id,
      () =>
        cardMutationText(
          f.cards.replyAs(
            { actor: "firstmate" },
            { cardId: id, text: ANSWER, waitsOn: [f.key("hos")] },
          ),
        ),
      /needs answers_message/,
    );
    f.firstmateReplies(id, undefined, asked);
    f.cards.closeOut({ kind: "firstmate" }, "idle");
    refused(f, id, () => f.firstmateReplies(id, [f.key("hos")], asked), /already answered/);
  });

  it("refuses a crewmate naming a message under another card, and a wait on a line that ends its card", () => {
    const f = fixture();
    const own = f.crewmateCard("scr");
    const other = f.firstmateCard("Which plan?");
    const elsewhere = f.captainSays(other);
    refused(
      f,
      own,
      () => f.crewmateReplies("scr", own, [f.key("hos")], elsewhere),
      /only the first mate/,
    );
    const asked = f.captainSays(own);
    refused(
      f,
      own,
      () =>
        f.cards.replyFromCrewmate("scr", {
          cardId: own,
          text: ANSWER,
          answersMessage: asked,
          waitsOn: [f.key("hos")],
          settles: "they chose to keep the host",
        }),
      /pass only one/,
    );
  });
});
