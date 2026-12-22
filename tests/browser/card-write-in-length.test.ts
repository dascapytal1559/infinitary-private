import { CARD_REPLY_MAX_CHARS } from "@shared/cards";
import { FRAME_BRIDGE_VERSION, type FrameAnswer } from "@shared/plugins/bridge";
import { frameCsp } from "@shared/plugins/containment";
import { buildFrameDocument } from "@shared/plugins/frameDocument";
import { expect, test } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { cardStylesheet } from "../../src/renderer/src/cards/prototypeSrcdoc";

/**
 * A Something else answer as long as a reply (INF-603). The captain wrote a
 * 488-character answer into a review card's Something else field, then asked
 * "Are there wording limits to this text box? There shouldn't be any limits."
 * The field takes as much as the field under the card, a reply's 4,000
 * characters, and the whole click stays within its bound. The body goes through the real bridge, frame document and
 * card stylesheet in a sandboxed frame, as a card's mount draws it, and the
 * words are typed with the browser's own keys.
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

type Reading = { type: string; document?: string; answers?: FrameAnswer[] };

/** The card in its frame, with its form on as a card's mount turns it on; answers every reading the bridge posts. */
async function mount(): Promise<Reading[]> {
  const frame = document.createElement("iframe");
  frame.name = FRAME;
  frame.title = FRAME;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "width:600px;height:460px;border:0";
  const heard: Reading[] = [];
  addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as Reading;
    heard.push(data);
    if (data.type !== "ready") return;
    for (const message of [
      { type: "keys", pictures: true, escape: false },
      { type: "initialize", document: data.document },
      { type: "form", fill: [], readOnly: false },
    ])
      frame.contentWindow?.postMessage({ fm: FRAME_BRIDGE_VERSION, ...message }, "*");
  });
  frame.srcdoc = buildFrameDocument({
    csp: frameCsp([]),
    theme: "dark",
    style: cardStylesheet(),
    html: BODY,
  });
  document.body.replaceChildren(frame);
  await expect.poll(() => heard.some((message) => message.type === "answers")).toBe(true);
  return heard;
}

/** The newest reading's answer to the question `name`: what the window keeps in the card's draft. */
function answerTo(heard: Reading[], name: string): FrameAnswer | undefined {
  const last = heard.filter((message) => message.type === "answers").at(-1);
  return last?.answers?.find((answer) => answer.name === name);
}

/** The Something else field of the question `name`: the most it takes and its words. */
const field = (name: string) =>
  commands.evaluateInFrame(
    FRAME,
    ((question: string) => {
      const shown = document
        .querySelector(`input[name="${question}"][data-inf-write-in]`)
        ?.closest("label")?.nextElementSibling as HTMLTextAreaElement | null;
      return { most: shown?.maxLength ?? null, words: shown?.value ?? null };
    }).toString(),
    name,
  ) as Promise<{ most: number | null; words: string | null }>;

test("a Something else field takes a reply's length, and the reading carries every word", async () => {
  const heard = await mount();
  await commands.clickInFrame(FRAME, 'label:has(> input[name="r22"][value="other"])', {
    x: 0.3,
    y: 0.5,
  });
  await expect.poll(() => field("r22")).toEqual({ most: CARD_REPLY_MAX_CHARS, words: "" });

  await userEvent.keyboard(WORDS);
  await expect.poll(() => answerTo(heard, "r22")?.written).toBe(WORDS);
  expect(await field("r22")).toEqual({ most: CARD_REPLY_MAX_CHARS, words: WORDS });
  expect(answerTo(heard, "r22")).toMatchObject({ values: [], changed: true });
});
