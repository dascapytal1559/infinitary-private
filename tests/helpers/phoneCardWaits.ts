import type { Core } from "@core/index";
import { seedTask } from "@core/tasks/seedTask";
import { cardWaitWords } from "@shared/cardWait";
import { cardThreadWaitWork } from "@shared/i18n/messages.generated";
import { clearPhoneCards } from "./phoneCrewCards";

/**
 * The phone's cards-waiting part (docs/card-threads.md, "A card that waits for
 * work"; the captain: "it's no longer under my decision. It's now kind of
 * waiting for the workers, waiting for other cards to be ready"): two of the
 * first mate's decisions, and the running work its answer to the captain's
 * concern names for both, through the same card service a first mate's reply
 * takes. Their return is the test home's own: the work's close wakes the
 * stand-in first mate, whose turn's end brings them back.
 */
const WORK = "phone-waits-work";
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
const CONCERN = "The export work changes this screen, so let that finish first.";
const ANSWER = "Right, this waits for the export work.";

type Until = (predicate: () => boolean) => Promise<void>;

/** Each fixture card's id as the card service gave it. */
const shown = new Map<string, string>();
const idOf = (card: string) => shown.get(card) ?? card;

/** Puts both decisions on the phone's stack, each on its own row under Waiting on you. */
async function raise(core: Core) {
  await clearPhoneCards(core);
  const { tasks, supervisor } = core.services;
  seedTask(tasks, { id: WORK, title: "Export every column of the log", status: "running" });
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
    choice: READ.actions[1]?.label,
    rows: [READ.task, OTHER.task],
  };
}

/** The captain's concern under the first card, and the first mate's answer, which names the work for both. */
function answer(core: Core) {
  const { tasks, supervisor } = core.services;
  const { cards } = supervisor;
  const key = tasks.get(WORK)?.key ?? "";
  const { id: answersMessage } = cards.addMessage(idOf(READ.card), "captain", CONCERN);
  for (const { card } of [READ, OTHER])
    cards.replyAs(
      { actor: "firstmate" },
      { cardId: idOf(card), text: ANSWER, waitsOn: [key], answersMessage },
    );
  cards.closeOut({ kind: "firstmate" }, "turn-end");
  cards.flushBroadcast();
  const waits = cardWaitWords([{ kind: "task", label: key }]);
  return { waits, line: cardThreadWaitWork({ waits }) };
}

/** The work closes; answers once the first mate's turn has brought both cards back. */
async function end(core: Core, until: Until) {
  const { tasks, supervisor } = core.services;
  tasks.close(WORK, { status: "done", reason: "finished", actor: "firstmate" });
  await until(() =>
    [READ, OTHER].every(({ card }) => {
      const open = supervisor.cards.get(idOf(card));
      return open !== undefined && open.awaiting === undefined;
    }),
  );
  return { returned: [READ.title, OTHER.title] };
}

/** One control request of this part, or undefined for one it does not own. */
export async function cardWaitsCommand(core: Core, until: Until, command: string) {
  switch (command) {
    case "card-waits-fixture":
      return await raise(core);
    case "card-waits-answer":
      return answer(core);
    case "card-waits-end":
      return await end(core, until);
    default:
      return undefined;
  }
}
