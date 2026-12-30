import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Core } from "@core/index";
import { clearPhoneCards } from "./phoneCrewCards";

/**
 * The computer side of the cards-reads phone part's advocate steps
 * (ios/Infinitary/InfinitaryUITests/PhoneJourney+AdvocateGuess.swift): a first mate's card on the
 * test home's real core, and the marks file as the program that guesses replaces it, so what the
 * phone draws came through the core's own watch, switch and push.
 */
export function phoneAdvocateGuessControls(core: Core, marksFile: string) {
  const cards = core.services.supervisor.cards;
  const story = {
    id: "phone-advocate-guess",
    title: "Pick the harbour survey's boat",
    actions: [
      { id: "book", label: "Book the survey", default: true as const },
      { id: "wait", label: "Not now" },
    ],
  };
  const body = (lead: string) => `<p>${lead}</p>
    <fieldset data-inf-options-only><legend>Which boat goes out?</legend>
    <label><input type="radio" name="boat" required value="pilot"> The pilot boat</label>
    <label><input type="radio" name="boat" required value="launch" data-inf-recommended> The survey launch</label></fieldset>`;
  let cardId = "";
  const marks: Record<string, unknown>[] = [];

  async function put(lead: string) {
    cardId = cards.addFirstmateCard({ ...story, body: body(lead) });
    cards.closeOut({ kind: "firstmate" }, "turn-end");
    cards.flushBroadcast();
    return { title: story.title };
  }

  /** Adds the guess for the version on the stage; every earlier version keeps its own entry in the file. */
  async function guess(change: { percent: number; not_sure: boolean }) {
    const offerId = (await core.dispatch("inf:cards:list", [])).find(
      (card) => card.id === cardId,
    )?.offerId;
    if (!offerId) throw new Error("The guessed card is not on the stage");
    marks.push({
      card_id: cardId,
      offer_id: offerId,
      fields: [{ field: "boat", value: "launch" }],
      action: "book",
      ...change,
    });
    mkdirSync(dirname(marksFile), { recursive: true });
    writeFileSync(`${marksFile}.part`, JSON.stringify({ version: 1, marks }));
    renameSync(`${marksFile}.part`, marksFile);
    return {};
  }

  /** The switch as the computer holds it, and what reached it from the card. */
  async function state() {
    const past = cards.past(cardId);
    return {
      on: (await core.dispatch("inf:settings:advocate-guess:get", [])).on,
      sent: past ? JSON.stringify({ ending: past.ending, answers: past.answers }) : "",
    };
  }

  const steps: Record<string, () => Promise<Record<string, unknown>>> = {
    "POST advocate-card": async () => {
      await clearPhoneCards(core);
      return put("The survey needs a boat before the crew books the harbour.");
    },
    "POST advocate-guess": () => guess({ percent: 86, not_sure: false }),
    "POST advocate-guess-unsure": () => guess({ percent: 52, not_sure: true }),
    "POST advocate-card-rewrite": () => put("The harbour is free on Tuesday, so the boat is next."),
    "POST advocate-past": async () => {
      await core.dispatch("inf:cards:show-past", [cardId]);
      return {};
    },
    "GET advocate-state": state,
  };
  return { command: (request: string) => steps[request]?.() };
}
