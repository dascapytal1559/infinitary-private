import type { Core } from "@core/index";
import { seedTask } from "@core/tasks/seedTask";
import { cardWaitWords } from "@shared/cardWait";
import { cardThreadWaitWork } from "@shared/i18n/messages.generated";
import { clearPhoneCards } from "./phoneCrewCards";
import type { Until } from "./phoneUntil";

/**
 * The phone's cards-waiting part (docs/card-threads.md, "A card that waits for
 * work"; the captain: "it's no longer under my decision. It's now kind of
 * waiting for the workers, waiting for other cards to be ready"): two of the
 * first mate's decisions, and the running work its answer to the captain's
 * concern names for both, through the same card service a first mate's reply
 * takes. Their return is the test home's own: the work's close wakes the
 * stand-in first mate, whose turn's end brings them back. A second concern
 * then names the next work, so a journey can choose while the cards wait.
 */
const WORKS = [
  {
    id: "phone-waits-work",
    title: "Export every column of the log",
    concern: "The export work changes this screen, so let that finish first.",
    answer: "Right, this waits for the export work.",
  },
  {
    id: "phone-waits-more",
    title: "Move the log to the new harbour",
    concern: "The move changes it again, so wait for that too.",
    answer: "Right, this waits for the move.",
  },
];
const READ = {
  task: "phone-waits-screen",
  card: "phone-waits-screen-card",
  title: "Which screen should open first?",
  body: "I recommend the tide chart: it is what you open most mornings.",
  actions: [
    { id: "chart", label: "The tide chart", default: true },
    { id: "log", label: "The harbour log" },
  ],
};
const OTHER = {
  task: "phone-waits-sort",
  card: "phone-waits-sort-card",
  title: "Sort the harbour log by date or by boat?",
  body: "I recommend by date, newest first.",
  actions: [
    { id: "date", label: "By date", default: true },
    { id: "boat", label: "By boat" },
  ],
};

/** Each fixture card's id as the card service gave it. */
const shown = new Map<string, string>();
const idOf = (card: string) => shown.get(card) ?? card;

/** Puts both decisions on the phone's stack, each on its own row under Waiting on you. */
async function raise(core: Core) {
  await clearPhoneCards(core);
  const { tasks, supervisor } = core.services;
  for (const { id, title } of WORKS) seedTask(tasks, { id, title, status: "running" });
  for (const { task, card, title, body, actions } of [OTHER, READ]) {
    // The card service settles the card's id; the decision row is filed under the one it gave.
    const id = supervisor.addFirstmateCard({
      id: card,
      title,
      body: `<p>${body}</p>`,
      actions,
      asking: true,
    });
    shown.set(card, id);
    tasks.capture.fileDecision({ id: task, title, cardId: id });
  }
  supervisor.cards.closeOut({ kind: "firstmate" }, "turn-end");
  supervisor.cards.flushBroadcast();
  return {
    title: READ.title,
    other: OTHER.title,
    main: READ.actions[0]?.label,
    choice: READ.actions[1]?.label,
    otherChoice: OTHER.actions[1]?.label,
    rows: [READ.task, OTHER.task],
  };
}

/** The first work still open: the one the next answer names, and the next close ends. */
function work(core: Core) {
  const open = WORKS.find(({ id }) => core.services.tasks.get(id)?.status === "active");
  if (!open) throw new Error("no work is left for the cards to wait for");
  return open;
}

/** The captain's concern under the first card, and the first mate's answer, which names the open work for both. */
function answer(core: Core) {
  const { tasks, supervisor } = core.services;
  const { cards } = supervisor;
  const { id: named, concern, answer: text } = work(core);
  const key = tasks.get(named)?.key ?? "";
  const { id: answersMessage } = cards.addMessage(idOf(READ.card), "captain", concern);
  for (const { card } of [READ, OTHER])
    cards.replyAs(
      { actor: "firstmate" },
      { cardId: idOf(card), text, waitsOn: [key], answersMessage },
    );
  cards.closeOut({ kind: "firstmate" }, "turn-end");
  cards.flushBroadcast();
  const waits = cardWaitWords([{ kind: "task", label: key }]);
  return { waits, line: cardThreadWaitWork({ waits }) };
}

/** The work closes; answers once the first mate's turn has brought both cards back. */
async function end(core: Core, until: Until) {
  const { tasks, supervisor } = core.services;
  tasks.close(work(core).id, { status: "done", reason: "finished", actor: "firstmate" });
  await until(() =>
    [READ, OTHER].every(({ card }) => {
      const open = supervisor.cards.get(idOf(card));
      return open !== undefined && open.awaiting === undefined;
    }),
  );
  return { returned: [READ.title, OTHER.title] };
}

/** The choice each decided card kept, in the rows' order; null for one still open. */
function chosen(core: Core) {
  const { cards } = core.services.supervisor;
  return {
    chosen: [READ, OTHER].map(({ card, actions }) => {
      const ending = cards.past(idOf(card))?.ending;
      const id = ending && "actionId" in ending ? ending.actionId : undefined;
      return actions.find((action) => action.id === id)?.label ?? null;
    }),
  };
}

/** One control request of this part, or undefined for one it does not own. */
export async function cardWaitsCommand(core: Core, until: Until, command: string) {
  switch (command) {
    case "card-waits-fixture":
      return await raise(core);
    case "card-waits-answer":
      return answer(core);
    case "card-waits-chosen":
      return chosen(core);
    case "card-waits-end":
      return await end(core, until);
    default:
      return undefined;
  }
}
