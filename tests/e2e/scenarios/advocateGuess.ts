import { resolveFirstmateCardId } from "../../../src/core/pi/cardTool";
import type { Scenario } from "../mockProvider";
import { sinceLastUser } from "../providerRequest";

/**
 * A first mate's card a guess is made for, put up in one version per captain turn under one id, and
 * read back through the first mate's own tool once it is answered.
 */
export const GUESSED_CARD_PROMPT = "show the search release plan at version ";
export const GUESSED_CARD_READ_PROMPT = "read the answered search release plan";

const EMITTED_ID = "search-release";
/** The id the card has on the record. */
export const GUESSED_CARD_ID = resolveFirstmateCardId(EMITTED_ID);
export const GUESSED_CARD_TITLE = "Plan the search page's first release";
/** The words only that version shows. */
export const GUESSED_CARD_LEADS = {
  1: "The search page needs a first release.",
  2: "The search page needs a first release, and its index is ready.",
} as const;

const QUESTIONS = `<fieldset><legend>What does the first release search?</legend>
  <label><input type="radio" name="scope" value="titles" data-inf-current required> Titles only</label>
  <label><input type="radio" name="scope" value="both" data-inf-recommended required> Titles and the whole text of every page, with its headings first</label>
  <label><input type="radio" name="scope" value="other" data-inf-write-in required> Something else</label></fieldset>
  <fieldset><legend>How are results ranked?</legend>
  <label><input type="radio" name="rank" value="words" data-inf-current required> By matching words</label>
  <label><input type="radio" name="rank" value="recent" data-inf-recommended required> Newest first</label>
  <label><input type="radio" name="rank" value="other" data-inf-write-in required> Something else</label>
  <table data-inf-tradeoff><tr><td></td><th>Useful first result</th><th>Easy to explain</th></tr>
  <tr data-inf-option="words"><td>By words</td><td data-inf-level="high">On topic</td><td data-inf-level="high">One rule</td></tr>
  <tr data-inf-option="recent"><td>Newest</td><td data-inf-level="low">Off topic</td><td data-inf-level="high">One rule</td></tr></table></fieldset>`;

export const advocateGuess: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream, latestUserTail, hasToolResults }) => {
    if (!isFirstmate || !wantsStream) return undefined;
    if (latestUserTail.includes(GUESSED_CARD_READ_PROMPT))
      return sinceLastUser(body).results.length > 0
        ? { text: "I read the answered plan." }
        : { calls: [{ name: "tasks", args: { card: GUESSED_CARD_ID } }] };
    if (hasToolResults || !latestUserTail.includes(GUESSED_CARD_PROMPT)) return undefined;
    const lead = latestUserTail.includes(`${GUESSED_CARD_PROMPT}2`)
      ? GUESSED_CARD_LEADS[2]
      : GUESSED_CARD_LEADS[1];
    return {
      calls: [
        {
          name: "emit_card",
          args: {
            id: EMITTED_ID,
            title: GUESSED_CARD_TITLE,
            body: `<p>${lead}</p>${QUESTIONS}`,
            actions: [
              { id: "later", label: "Not now" },
              { id: "go", label: "Approve and build", default: true },
            ],
          },
        },
      ],
    };
  };
