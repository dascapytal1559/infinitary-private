import type { Core } from "@core/index";
import { clearPhoneCards } from "./phoneCrewCards";

const TITLE = "Yes, crewmates on the Mac mini are waiting in its test line";
const FIRST_WORDS = "<p>Four builds wait in the Mac mini's test line behind one long check.</p>";
const ADDED = "The Mac mini has memory to spare: it is not running out.";
/** A line that hands off answers nothing (INF-2225), so the captain's question still waits on the revision. */
const HAND_OFF =
  "I can't see the mini's live memory from here, so I don't know yet. I'll update this card with the answer.";
const ANSWER = "No: it has memory to spare. I added that to the card.";
const ACTIONS = [
  { id: "backlog", label: "Move the four newest builds to the backlog" },
  { id: "drain", label: "Let it drain", default: true },
];

/** Three headings long enough together that the line naming them is wider than a phone (INF-1281). */
const SECTIONS = {
  first:
    "<h3>How long the four builds have waited</h3><p>The oldest has waited 40 minutes.</p>" +
    "<h3>What the long check still has to finish</h3><p>Two of its nine parts are left.</p>" +
    "<h3>Which builds another computer could take</h3><p>The two newest could move.</p>" +
    "<p>The third needs a Mac.</p><p>The oldest has already started.</p>",
  revised:
    "<h3>How long the four builds have waited</h3><p>The oldest has waited 55 minutes.</p>" +
    "<h3>What the long check still has to finish</h3><p>One of its nine parts is left.</p>" +
    "<h3>Which builds another computer could take</h3><p>None, now that the line is moving.</p>",
};

/**
 * INF-2565: a first mate card whose thread the captain is reading when the card is revised. The revision keeps the
 * card's id with a new body, so it is a new offer, and carries the answer naming the captain's question.
 */
export function phoneFlipCard(core: Core) {
  let id = "";
  let question: number | undefined;
  let sections = false;
  const offerId = () =>
    core.services.supervisor.cards.snapshot().find((card) => card.id === id)?.offerId ?? null;
  const settle = () => {
    core.services.supervisor.cards.closeOut({ kind: "firstmate" }, "turn-end");
    core.services.supervisor.cards.flushBroadcast();
  };
  return {
    /** Raises the card alone on the test home, with SECTIONS in its body when `body` is "sections". */
    async raise(body: string) {
      sections = body === "sections";
      await clearPhoneCards(core);
      const { supervisor } = core.services;
      id = supervisor.addFirstmateCard({
        id: "phone-flip",
        title: TITLE,
        body: `${FIRST_WORDS}${sections ? SECTIONS.first : ""}`,
        actions: ACTIONS,
      });
      question = supervisor.cards.addMessage(
        id,
        "captain",
        "but is the mini indeed running out of ram?",
      ).id;
      supervisor.cards.addMessage(id, "firstmate", HAND_OFF);
      settle();
      return { id, shown: { offerId: offerId(), title: TITLE, mate: HAND_OFF } };
    },
    /** A second revision names its own `added` words in `body`: one with the first's keeps the card's offer. */
    revise(body: string) {
      const { supervisor } = core.services;
      const { added = ADDED } = JSON.parse(body || "{}") as { added?: string };
      supervisor.addFirstmateCard({
        id,
        title: TITLE,
        body: `${FIRST_WORDS}<p>${added}</p>${sections ? SECTIONS.revised : ""}`,
        actions: ACTIONS,
        reply: ANSWER,
        answersMessage: question,
      });
      settle();
      return {
        added,
        answer: ANSWER,
        offerId: offerId(),
        messages: supervisor.cards.thread(id),
      };
    },
  };
}
