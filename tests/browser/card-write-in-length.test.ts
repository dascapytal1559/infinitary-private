import { CARD_REPLY_MAX_CHARS } from "@shared/cards";
import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { answerTo, mountCardForm, writeInField } from "./cardForm";

/**
 * A Something else answer as long as a reply (INF-603). The captain wrote a
 * 488-character answer into a review card's Something else field, then asked
 * "Are there wording limits to this text box? There shouldn't be any limits."
 * The field takes as much as the field under the card, a reply's 4,000
 * characters. The body goes through the real bridge, frame document and card
 * stylesheet in a sandboxed frame, as a card's mount draws it. What happens
 * past the limit is card-write-in-limit.test.tsx's.
 */

const FRAME = "write-in-length";

// The review card's question the captain answered in their own words.
const BODY = `
  <h3>22. Touch ID on a Mac without a sensor</h3>
  <fieldset><legend>Build it?</legend>
    <label><input type="radio" name="r22" value="yes" required data-inf-recommended> Yes: replace the sensor test with 'Never accept this computer's password'</label>
    <label><input type="radio" name="r22" value="yes-up" required> Yes, and draft it for upstream too</label>
    <label><input type="radio" name="r22" value="no" required> No, keep it as built</label>
    <label><input type="radio" name="r22" value="other" required data-inf-write-in> Something else</label>
  </fieldset>`;

// The captain's written answers to rows 22 and 23 of that card, as one answer.
const WORDS =
  "Does this interfere with our intention for the headless Mac Mini to be as autonomous as possible? I'm reading this as yes it still adheres to our intention. It's as autonomous as our laptop is, because it only asks us for our approval when it's something important. And for the Mac Mini, because it can't ask itself because no user will be there to click it, we essentially just forward that request to us, the laptop. So if my understanding is correct, then go ahead with clearer wording. I actually think Run Books should use its own viewer, much like the other registry pages. At the moment I have to open Finder and I have to open Obsidian to view it. I don't think all of that is good UX.";

// The same answer written over and over until it holds as many characters as a reply.
const FULL = WORDS.padEnd(CARD_REPLY_MAX_CHARS, ` ${WORDS}`);

test("a Something else field takes a reply's length, and the reading carries every word", async () => {
  const heard = await mountCardForm(FRAME, BODY);
  await commands.clickInFrame(FRAME, 'label:has(> input[name="r22"][value="other"])', {
    x: 0.3,
    y: 0.5,
  });
  await expect.poll(() => writeInField(FRAME, "r22")).toEqual({ shown: true, words: "" });

  await userEvent.keyboard(WORDS);
  await expect.poll(() => answerTo(heard, "r22")?.written).toBe(WORDS);
  expect(await writeInField(FRAME, "r22")).toEqual({ shown: true, words: WORDS });
  expect(answerTo(heard, "r22")).toMatchObject({ values: [], changed: true });

  await page.frameLocator(page.getByTitle(FRAME)).getByRole("textbox").fill(FULL);
  await expect.poll(() => answerTo(heard, "r22")?.written).toBe(FULL);
  expect(await writeInField(FRAME, "r22")).toEqual({ shown: true, words: FULL });
});
